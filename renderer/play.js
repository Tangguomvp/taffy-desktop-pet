import { createPlayStage } from "./play-stage.mjs";
import { mountStars, starsGoal } from "./play-stars.mjs";
import { mountMemory, mountRps, memoryGoal, rpsGoal } from "./play-duels.mjs";
import { mountFishing, fishingGoal } from "./play-fishing.mjs";
import { mountRhythm, rhythmGoal } from "./play-rhythm.mjs";
import { DIFFICULTIES, chooseGame, enabledGames, playOptions } from "./play-options.mjs";
import { BADGES, GAMES, LEVELS, SAVE_KEY, earned, interact, isRequested, levelOf, reaction, readSave, totalGames } from "./play-state.mjs";
import { pop } from "./play-fx.mjs";
import { configureSound, playSound, preloadSounds, stopAllSounds } from "./sound.mjs";

const $ = s => document.querySelector(s);
const scene = $("#petScene"), area = $("#gameArea"), care = $("#care");
const mounts = { stars: mountStars, memory: mountMemory, rps: mountRps, fishing: mountFishing, rhythm: mountRhythm };
const details = {
  stars: ["移动篮子接星星和爱心", starsGoal],
  memory: ["跟着小菲按顺序做动作", memoryGoal],
  rps: ["猜猜小菲会出什么", rpsGoal],
  fishing: ["等浮漂下沉，点击收竿", fishingGoal],
  rhythm: ["跟着爪印点击或按 A S D", rhythmGoal],
};
const icon = id => id === "fish" ? '<img src="./play-fish.svg" alt="">' :
  `<svg aria-hidden="true"><use href="./play-art.svg#${id}"/></svg>`;
const guide = "摸摸我的头，或把小鱼干拖给我吧～";
let stage, playing, disposeGame, trickTimer, toastTimer;
let view = "home";
let gaze = true;
let prefs = playOptions(), lastGame, roundLevel, round = 0;
let loadedPrefs = false;
function preferences(settings) {
  gaze = settings.gaze !== false;
  configureSound({ volume: settings.soundVolume, muted: settings.soundMuted });
  if (settings.soundMuted) stopAllSounds();
  prefs = playOptions({ ...prefs, ...settings });
  loadedPrefs = true;
  if (Object.hasOwn(GAMES, view) && !enabledGames(prefs).includes(view)) {
    const wasPlaying = playing;
    home();
    if (wasPlaying) notify("本局已退出，之前的纪录已保留");
  } else refresh();
}
configureSound({ muted: true });
preloadSounds({ voices: false });
function react(action, line, seconds) {
  stage?.play(action, seconds);
  if (line) $("#speech").textContent = line;
}
function notify(text) {
  clearTimeout(toastTimer);
  $("#notice").textContent = text;
  $("#notice").hidden = false;
  toastTimer = setTimeout(() => $("#notice").hidden = true, 2300);
}
function splash(type) {
  pop(scene, scene.clientWidth / 2, scene.clientHeight * (type === "trick" ? .47 : .35), type);
}
function careFor(type) {
  if (!stage || playing) return;
  const change = interact(type, { requested: isRequested(type) });
  if (change.reason) return notify(change.reason);
  stopTrick();
  refresh(change.state);
  react(...reaction(type));
  playSound(type === "head" ? "purr" : type === "body" ? "blip" : "chirp", .62);
  splash(type);
  notify(`亲密度 +${change.bond}` + (change.unlock ? `  ·  解锁「${change.unlock.trick}」` :
    change.badges.length ? `  ·  获得「${change.badges[0][1]}」` : ""));
}
function stopTrick() {
  clearTimeout(trickTimer);
  $("#trickList").hidden = true;
}
function perform(level, index = 0) {
  if (playing) return;
  const steps = LEVELS[level].steps;
  react(...steps[index], 2.6);
  playSound(index ? "chirp" : "swoosh", .5);
  splash("trick");
  if (steps[index + 1]) trickTimer = setTimeout(() => perform(level, index + 1), 2620);
}
function badges(state) {
  area.innerHTML = '<div id="badges">' + BADGES.map(([key, title, rule, has]) =>
    `<div class="medal ${has(state) ? "won" : ""}">
      ${icon(key)}<div><b>${title}</b><small>${rule}</small></div>
      <span aria-label="${has(state) ? "已获得" : "未获得"}">${has(state) ? "✓" : ""}</span>
    </div>`).join("") + "</div>";
}
function refresh(state = readSave()) {
  const level = levelOf(state), next = LEVELS[level + 1];
  $("#snacks").textContent = "×" + state.snacks;
  $("#book b").textContent = earned(state).length + "/" + BADGES.length;
  $("#bond strong").textContent = state.bond;
  $("#bond b").textContent = "Lv." + (level + 1) + "  " + LEVELS[level].name;
  $("#goal").textContent = next ? `再攒 ${next.at - state.bond} 点解锁「${next.trick}」` : "撒娇表演已全部解锁";
  $("#progress").textContent = next ? state.bond + " / " + next.at : "满级";
  $(".meter div").style.width = (next ? 100 * state.bond / next.at : 100) + "%";
  $("#tricks").classList.toggle("locked", !level);
  $("#trickList").innerHTML = LEVELS.slice(1).map((item, i) =>
    `<button data-level="${i + 1}" ${i >= level ? "disabled" : ""}>${item.trick}<small>${i >= level ? item.at + " 点解锁" : "播放 ▷"}</small></button>`).join("");
  const shown = enabledGames(prefs);
  $("#choices").hidden = $("footer").hidden = !shown.length;
  $("#noGames").hidden = !!shown.length;
  $("#choices").dataset.count = shown.length;
  $("#randomPlay").hidden = shown.length < 2;
  $("#randomPlay").disabled = !stage || !loadedPrefs;
  $("#mode").textContent = DIFFICULTIES[prefs.gameDifficulty] + "档";
  for (const key of Object.keys(GAMES)) {
    const button = $(`[data-game="${key}"]`);
    button.hidden = !shown.includes(key);
    button.disabled = button.hidden || !stage || !loadedPrefs;
    const game = state[key];
    button.querySelector("small").textContent = details[key][1](prefs.gameDifficulty);
    button.querySelector("em").textContent = !game.plays ? "" :
      key === "rps" ? `${game.plays} 场 · 赢了 ${game.wins} 场` : `最高 ${game.best} 分`;
  }
  $("#inside nav span").textContent = view === "book" ? `共玩了 ${totalGames(state)} 场` :
    (state[view] ? `${DIFFICULTIES[roundLevel]}档 · 已玩 ${state[view].plays} 场` : "");
  if (view === "book") badges(state);
}
function switchView(key, active = false) {
  round++;
  disposeGame?.();
  disposeGame = null;
  stopTrick();
  playing = active;
  view = key;
  area.replaceChildren();
  $("#notice").hidden = true;
  $("#home").hidden = key !== "home";
  $("#inside").hidden = key === "home";
  $("#book").hidden = key !== "home";
  $("#bond").hidden = key !== "home";
  $("#care").hidden = active || !stage;
  $("#inside h2").textContent = key === "book" ? "我的徽章册" : GAMES[key] || "";
  refresh();
  if (key !== "home") $("#back").focus({ preventScroll: true });
}
function home() {
  const prev = view;
  switchView("home");
  react("idle", guide);
  const focus = prev === "book" ? $("#book") : $(`[data-game="${prev}"]:enabled`) || $("#options");
  focus.focus({ preventScroll: true });
}
function finish(key, result) {
  if (!playing || view !== key) return;
  const change = interact(key, result);
  switchView(key);
  playSound(result.won ? "chirp" : "blip", .6);
  react(result.won ? "doubleHeart" : "cheer", result.won ? "赢啦！送你一颗大大的心！" : "下一局我给你加油喵～");
  if (result.won) splash("trick");
  const score = key === "rps" ? "" : `<strong>${result.score} 分${change.record ? " · 新纪录" : ""}</strong>`;
  area.innerHTML = `<section id="result">
    ${icon(result.won ? "cup" : "paw")}
    <h2>${result.won ? "挑战成功！" : "再试一次吧！"}</h2>
    ${score}<p></p>
    <div class="rewards">${icon("heart")} 亲密度 +${change.bond} ${icon("fish")} 小鱼干 +${change.snacks}</div>
    <div class="gains">${change.badges.map(b => `<span>获得「${b[1]}」</span>`).join("")}
      ${change.unlock ? `<span>解锁「${change.unlock.trick}」</span>` : ""}</div>
    <div class="again"><button id="toHome">回游乐屋</button><button id="retry">再玩一局</button></div>
  </section>`;
  $("#result p").textContent = result.summary;
  $("#toHome").onclick = home;
  $("#retry").onclick = () => start(key);
  $("#retry").focus({ preventScroll: true });
}
function start(key) {
  if (playing || !loadedPrefs || !stage || !enabledGames(prefs).includes(key)) return;
  lastGame = key;
  roundLevel = prefs.gameDifficulty;
  switchView(key, true);
  const current = round;
  if (key === "stars") react("idle", "接住星星，别让它们溜走啦！");
  disposeGame = mounts[key](area, {
    difficulty: roundLevel, react, finish: r => { if (round === current) finish(key, r); },
    onCatch: bonus => playSound(bonus ? "chirp" : "blip", .3),
  });
}
for (const [key, name] of Object.entries(GAMES)) {
  const button = document.createElement("button");
  button.dataset.game = key;
  button.disabled = true;
  button.innerHTML = `${icon(key)}<span><b>${name}</b>${details[key][0]}</span><span class="rules"><small></small><em></em></span><i aria-hidden="true">›</i>`;
  button.onclick = () => start(key);
  $("#choices").append(button);
}
$("#randomPlay").onclick = () => start(chooseGame(prefs, lastGame));
$("#options").onclick = $("#pickGames").onclick = () => window.pet.openSettings("play");
$("#book").onclick = () => {
  switchView("book");
  react("twinkle", "一起收集闪闪发亮的小徽章吧！");
};
$("#back").onclick = home;
$("#tricks").onclick = () => $("#trickList").hidden = !$("#trickList").hidden;
$("#trickList").onclick = e => {
  const button = e.target.closest("button");
  if (!button || button.disabled) return;
  stopTrick();
  perform(Number(button.dataset.level));
};
document.addEventListener("pointerdown", e => {
  if (!e.target.closest("#trickList,#tricks")) $("#trickList").hidden = true;
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.repeat) return;
  if (!$("#trickList").hidden) $("#trickList").hidden = true;
  else if (view !== "home") home();
});
$('[data-care="head"]').onclick = () => careFor("head");
const feed = $('[data-care="feed"]');
let drag;
feed.onpointerdown = e => {
  if (e.button || !e.isPrimary) return;
  feed.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
};
feed.onpointermove = e => {
  if (drag?.id !== e.pointerId) return;
  if (!drag.icon && Math.hypot(drag.x - e.clientX, drag.y - e.clientY) > 6) {
    drag.icon = new Image();
    drag.icon.src = "./play-fish.svg";
    drag.icon.id = "dragFish";
    document.body.append(drag.icon);
  }
  if (drag.icon) drag.icon.style.transform = `translate(${e.clientX - 27}px,${e.clientY - 23}px)`;
};
function clearDrag() { drag?.icon?.remove(); drag = null; }
feed.onlostpointercapture = clearDrag;
feed.onpointerup = e => {
  if (drag?.id !== e.pointerId) return;
  if (drag.icon) {
    if (stage.hitTest(e.clientX, e.clientY)) careFor("feed");
    else notify("拖到小菲身上再松手哦～");
  } else careFor("feed");
  clearDrag();
};
feed.onclick = e => { if (!e.detail) careFor("feed"); }; // 键盘或辅助设备
window.addEventListener("blur", clearDrag);
window.addEventListener("storage", e => { if (e.key === SAVE_KEY) refresh(); });
const unsubscribe = window.pet.onSettings(preferences);
window.addEventListener("pagehide", () => { round++; unsubscribe?.(); stopTrick(); disposeGame?.(); });
refresh();
window.pet.getSettings().then(settings => {
  if (!loadedPrefs) preferences(settings);
}).catch(() => { if (!loadedPrefs) preferences({ soundMuted: true }); });
try {
  stage = await createPlayStage(scene, { onPet: careFor, followPointer: () => gaze });
  if (view === "home") react("wave", guide);
  care.hidden = false;
  refresh();
} catch (error) {
  console.error("游乐屋模型载入失败", error);
  $("#speech").textContent = "小菲没能加载，检查模型文件后再试一次吧。";
}
