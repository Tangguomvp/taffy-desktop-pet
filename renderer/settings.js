import { setupNavigation } from "./settings-nav.mjs";
import { setupDaySettings } from "./day-settings.mjs";
import { GAMES, GAME_IDS, DIFFICULTIES, VISIT_SPEEDS, AFFECTION_RATES, COMPANION_CHOICES, playOptions, enabledGames } from "./play-options.mjs";
import { MEMORY_KEY, readMemories, clearMemories } from "./companion-memory.mjs";

const SIZE_LABELS = ["很小", "小", "中", "大"];

const alwaysOnTopEl = document.getElementById("alwaysOnTop");
const walkModeEl = document.getElementById("walkMode");
const visitModeEl = document.getElementById("visitMode");
const sizesEl = document.getElementById("sizes");
const apiKeyEl = document.getElementById("apiKey");
const keyHintEl = document.getElementById("keyHint");
const saveKeyEl = document.getElementById("saveKey");
const versionEl = document.getElementById("version");
const buildEl = document.getElementById("build");
const updateHintEl = document.getElementById("updateHint");
const checkUpdateEl = document.getElementById("checkUpdate");
const installUpdateEl = document.getElementById("installUpdate");
const actionsEl = document.getElementById("actions");
const outfitsEl = document.getElementById("outfits");
const gazeEl = document.getElementById("gaze");
const autoStartEl = document.getElementById("autoStart");
const scaleEl = document.getElementById("scale");
const scaleValueEl = document.getElementById("scaleValue");
const opacityEl = document.getElementById("opacity");
const opacityValueEl = document.getElementById("opacityValue");
const soundMutedEl = document.getElementById("soundMuted");
const soundVoiceEl = document.getElementById("soundVoice");
const soundVolumeEl = document.getElementById("soundVolume");
const soundVolumeValueEl = document.getElementById("soundVolumeValue");
const agentCurlEl = document.getElementById("agentCurl");
const agentHintEl = document.getElementById("agentHint");
const copyAgentEl = document.getElementById("copyAgent");
const visitPaces = ["visitPace", "hugPace", "kissPace"].map(id => document.getElementById(id));
const visitSwitches = ["bondCling", "eyeRub"].map(id => document.getElementById(id));
const gamesEnabled = document.getElementById("gamesEnabled");
const toggles = document.getElementById("gameToggles");
const levels = document.getElementById("levels");
const gameHint = document.getElementById("gameHint");
const byId = id => document.getElementById(id);
const companionSelects = Object.keys(COMPANION_CHOICES).map(byId);
const companionSwitches = ["handHold", "autoSeat", "touchZones", "memories"].map(byId);

for (const select of visitPaces) {
  const choices = select.id === "visitPace" ? VISIT_SPEEDS : AFFECTION_RATES;
  for (const [key, title] of Object.entries(choices)) select.add(new Option(title, key));
}
toggles.innerHTML = GAME_IDS.map(id => `<label>
  <svg aria-hidden="true"><use href="./play-art.svg#${id}"/></svg>${GAMES[id]}
  <input id="game-${id}" data-game="${id}" type="checkbox" role="switch">
</label>`).join("");
levels.innerHTML = Object.entries(DIFFICULTIES).map(([id, name]) =>
  `<button type="button" data-level="${id}">${name}</button>`).join("");

async function savePlay(patch, notice) {
  try {
    paint(await window.pet.setSettings(patch));
    status(patch.apiKey ? "密钥已保存" : "更改已保存");
    return true;
  }
  catch {
    try { paint(await window.pet.getSettings()); } catch { /* 保留界面供重试 */ }
    status("没能保存设置，请重试。",true);
    if (notice) notice.textContent = "没能保存设置，请重试。";
    return false;
  }
}
gamesEnabled.onchange = () => savePlay({ gamesEnabled: gamesEnabled.checked });
toggles.onchange = () => savePlay({
  hiddenGames: [...toggles.querySelectorAll("input:not(:checked)")].map(el => el.dataset.game),
});
levels.onclick = e => {
  if (e.target.dataset.level) savePlay({ gameDifficulty: e.target.dataset.level });
};
for (const select of visitPaces) select.onchange = () => savePlay({ [select.id]: select.value });
for (const input of visitSwitches) input.onchange = () => savePlay({ [input.id]: input.checked });

for (const select of companionSelects) {
  for (const [value, label] of Object.entries(COMPANION_CHOICES[select.id])) select.add(new Option(label, value));
  select.onchange = () => savePlay({ [select.id]: select.value }, byId("companionNotice"));
}
for (const input of companionSwitches) {
  input.onchange = () => savePlay({ [input.id]: input.checked }, byId("companionNotice"));
}
byId("tryHand").onclick = () => window.pet.petCommand("hand-invite");
byId("trySeat").onclick = () => window.pet.petCommand("seat-toggle");

const personaHints = {
  off: "保留原有的互动反应和待机动作。",
  gentle: "喜欢送小心心，安静时会侧耳听、哼小曲。",
  clingy: "摸完头还想贴贴，喜欢往你这边靠。",
  shy: "被逗时会害羞地躲脸，闲下来爱拢头发。",
  lively: "喜欢碰爪和打气，闲着也会点脚哼歌。",
  lazy: "喜欢慢悠悠地点头，站久了会换个重心。",
};

function paintCompanion(options) {
  for (const select of companionSelects) select.value = options[select.id];
  for (const input of companionSwitches) input.checked = options[input.id];
  byId("handDelay").disabled = byId("tryHand").disabled = !options.handHold;
  byId("seatDelay").disabled = byId("seatSwing").disabled = byId("trySeat").disabled = !options.autoSeat;
  byId("touchScale").disabled = !options.touchZones;
  byId("emotionStrength").disabled = options.personality === "off";
  byId("memoryMode").disabled = !options.memories;
  byId("personaHint").textContent = personaHints[options.personality] +
    (options.personality === "off" ? "" : "摸摸头试试，心情会随时间慢慢平复。");
  byId("memoryHint").textContent = !options.memories ? "已暂停记录，互动时也不会用到回忆。" :
    options.memoryMode === "daily" ? "记录初次互动和重要日子，还会保留最近 30 天的互动小记。" :
      "只新增初次互动和重要日子的回忆，继续统计互动偏好。";
  byId("companionNotice").textContent = "";
  paintBook();
}

const memoryBook = byId("memoryBook");
const entries = byId("memoryEntries");
const memoryStatus = byId("memoryStatus");
function paintBook() {
  const book = readMemories();
  const enabled = byId("memories").checked;
  byId("memoryDays").textContent = "相伴 " + book.days + " 天";
  if (!memoryBook.open) return;
  const favorites = [
    ["最常互动", book.favorite], ["常穿", book.favoriteOutfit], ["常玩", book.favoriteGame],
  ];
  byId("memoryFavorites").replaceChildren(...favorites.filter(([, value]) => value).map(([name, value]) => {
    const item = document.createElement("span");
    item.textContent = name + " · " + value;
    return item;
  }));
  byId("memoryGuide").textContent = !enabled ? "开启本地长期记忆后可以重播。" :
    book.entries.length ? "重播代表动作，不重复发放奖励。" : "还没有回忆，试着摸摸小菲的头吧。";
  byId("exportMemories").disabled = byId("clearMemories").disabled = !book.days && !book.entries.length;
  const list = document.createDocumentFragment();
  for (const entry of book.entries) {
    const item = document.createElement("li");
    const replay = document.createElement("button");
    replay.type = "button";
    replay.textContent = "重播";
    replay.disabled = !enabled;
    replay.setAttribute("aria-label", "重播" + entry.title);
    replay.onclick = () => window.pet.petCommand("memory-play:" + entry.id);
    const date = document.createElement("time");
    date.textContent = date.dateTime = entry.date;
    const line = document.createElement("p");
    line.className = "hint";
    line.textContent = entry.line;
    item.append(replay, date, entry.title, line);
    list.append(item);
  }
  entries.replaceChildren(list);
}

memoryBook.ontoggle = paintBook;
window.addEventListener("storage", event => {
  if (event.key === MEMORY_KEY || event.key === null) {
    memoryStatus.textContent = "";
    paintBook();
  }
});
byId("exportMemories").onclick = () => {
  const json = JSON.stringify(readMemories(), null, 2);
  const link = document.createElement("a");
  link.download = "小菲的回忆册.json";
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
const clearDialog = byId("clearDialog");
byId("clearMemories").onclick = () => clearDialog.showModal();
byId("cancelClear").onclick = () => clearDialog.close();
byId("confirmClear").onclick = () => {
  clearDialog.close();
  memoryStatus.textContent = clearMemories() ? "回忆册已清空。" : "清空失败，请稍后重试。";
  paintBook();
};

const paintDay = setupDaySettings(byId("dayOptions"), savePlay);
const status = setupNavigation();
function paintPlay(settings) {
  const options = playOptions(settings);
  paintDay(options);
  paintCompanion(options);
  gamesEnabled.checked = options.gamesEnabled;
  document.getElementById("gamePreferences").hidden = !options.gamesEnabled;
  const count = enabledGames(options).length;
  document.getElementById("gameCount").textContent = options.gamesEnabled ? count + " / " + GAME_IDS.length : "";
  for (const input of toggles.querySelectorAll("input")) input.checked = !options.hiddenGames.includes(input.dataset.game);
  for (const button of levels.children) button.setAttribute("aria-pressed", button.dataset.level === options.gameDifficulty);
  document.getElementById("difficultyHint").textContent = ({
    easy: "留出更多反应时间，从下一局生效。",
    normal: "保持经典规则，难度从下一局生效。",
    hard: "加快节奏或提高目标，从下一局生效。",
  })[options.gameDifficulty];
  gameHint.textContent = count ? "关闭正在玩的游戏会退出本局，已有纪录保留。" :
    "小游戏已全部隐藏，仍可摸头、投喂和撒娇。";
  for (const select of visitPaces) select.value = options[select.id];
  for (const input of visitSwitches) input.checked = options[input.id];
  document.getElementById("visitOptions").hidden = visitModeEl.value === "off";
}

const pct = (value) => Math.round(Number(value || 0) * 100) + "%";

function paint(settings) {
  if (!settings) return;
  alwaysOnTopEl.checked = Boolean(settings.alwaysOnTop);
  walkModeEl.checked = Boolean(settings.walkMode);
  visitModeEl.value = settings.visitMode || "come";
  paintPlay(settings);
  versionEl.textContent = settings.version ? "v" + settings.version : "";
  buildEl.textContent = settings.rendererBuild ? "· " + settings.rendererBuild : "· 旧版渲染层";
  keyHintEl.textContent = settings.hasApiKey
    ? "已保存密钥。需要更换时，输入新的密钥并保存。"
    : "保存密钥后，右键小菲选择「聊聊天」即可开始对话。";
  apiKeyEl.placeholder = settings.hasApiKey ? "已保存，留空则不修改" : "sk-...";

  installUpdateEl.disabled = !settings.updateDownloaded;
  if (!settings.canCheckUpdate) {
    updateHintEl.textContent = "这版还没有配置更新源，等作者发布新版本就行。";
    checkUpdateEl.disabled = true;
    installUpdateEl.disabled = true;
  } else if (settings.updateDownloaded) {
    updateHintEl.textContent = "新版本 v" + (settings.updateVersion || "") + " 已下载，可以安装。";
  }

  gazeEl.checked = settings.gaze !== false;
  autoStartEl.checked = Boolean(settings.autoStart);
  if (Number.isFinite(settings.scaleMin)) scaleEl.min = String(settings.scaleMin);
  if (Number.isFinite(settings.scaleMax)) scaleEl.max = String(settings.scaleMax);
  if (Number.isFinite(settings.scale)) {
    scaleEl.value = String(settings.scale);
    scaleValueEl.textContent = pct(settings.scale);
  }
  if (Number.isFinite(settings.opacity)) {
    opacityEl.value = String(settings.opacity);
    opacityValueEl.textContent = pct(settings.opacity);
  }
  soundMutedEl.checked = Boolean(settings.soundMuted);
  soundVoiceEl.checked = settings.soundVoice !== false;
  byId("audioHint").textContent = settings.soundMuted
    ? "已静音。调整音量或语音偏好后，取消静音即可听到。"
    : "关闭语音台词后，仍会保留摸头、点击等互动音效。";
  if (Number.isFinite(settings.soundVolume)) {
    soundVolumeEl.value = String(settings.soundVolume);
    soundVolumeValueEl.textContent = pct(settings.soundVolume);
  }
  if (settings.agentPort) {
    const payload = JSON.stringify({ state: "coding" });
    agentCurlEl.textContent =
      'curl -X POST http://127.0.0.1:' + settings.agentPort + '/status \\\n' +
      '  -H "x-pet-token: ' + settings.agentToken + '" \\\n' +
      '  -H "content-type: application/json" \\\n' +
      "  -d '" + payload + "'";
    agentHintEl.textContent = "状态可选：thinking / coding / running / waiting / error / done / idle，也可以带 text 自定义台词。";
  } else {
    agentCurlEl.textContent = "（接口没起来，可能端口都被占用了）";
  }

  const presets = [200,280,360,460];
  [...sizesEl.children].forEach((btn,i) => {
    const active = settings.width === presets[i] || (!settings.width && settings.sizeIndex === i);
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

// 只创建一次，保存后焦点仍停留在刚选中的按钮上。
SIZE_LABELS.forEach((label, i) => {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.addEventListener("click", () => savePlay({ sizeIndex: i }));
  sizesEl.appendChild(btn);
});

for (const el of [alwaysOnTopEl, walkModeEl, gazeEl, autoStartEl, soundMutedEl, soundVoiceEl]) {
  el.onchange = () => savePlay({[el.id]: el.checked});
}

visitModeEl.onchange = () => savePlay({ visitMode: visitModeEl.value });
document.getElementById("tryHug").onclick = () => window.pet.petCommand("ask-hug");
document.getElementById("tryPat").onclick = () => window.pet.petCommand("ask-pat");
document.getElementById("tryFish").onclick = () => window.pet.petCommand("ask-fish");
document.getElementById("tryRubEyes").onclick = () => window.pet.studioPlayAction("rubEyes");

// 拖动时仅更新读数，松手时保存一次。
for (const [el,value] of [[scaleEl,scaleValueEl],[opacityEl,opacityValueEl],[soundVolumeEl,soundVolumeValueEl]]) {
  el.oninput = () => { value.textContent = pct(el.value); };
  el.onchange = () => savePlay({[el.id]:Number(el.value)});
}

copyAgentEl.addEventListener("click", async () => {
  const text = agentCurlEl.textContent || "";
  try {
    await navigator.clipboard.writeText(text);
    agentHintEl.textContent = "curl 已复制喵，粘到终端里改一下 state 就行。";
  } catch {
    agentHintEl.textContent = "复制失败，手动选中上面那段吧。";
  }
});

saveKeyEl.addEventListener("click", async () => {
  const key = apiKeyEl.value.trim();
  if (!key) {
    keyHintEl.textContent = "请先填写密钥。";
    return;
  }
  if (await savePlay({ apiKey:key },keyHintEl)) {
    apiKeyEl.value = "";
    keyHintEl.textContent = "密钥已保存。";
  }
});

document.getElementById("play").addEventListener("click", () => window.pet.openStudio("play"));
actionsEl.addEventListener("click", () => window.pet.openStudio("actions"));
outfitsEl.addEventListener("click", () => window.pet.openStudio("outfits"));

checkUpdateEl.addEventListener("click", async () => {
  updateHintEl.textContent = "正在检查更新喵…";
  const res = await window.pet.checkUpdate();
  if (res && res.error === "no-feed") updateHintEl.textContent = "更新源还没配置喵。";
});

installUpdateEl.addEventListener("click", () => {
  window.pet.installUpdate();
});

window.pet.onUpdate("update-available", (v) => {
  updateHintEl.textContent = "发现新版本 v" + v + "，正在下载喵…";
});
window.pet.onUpdate("update-progress", (p) => {
  updateHintEl.textContent = "正在下载更新 " + p + "% 喵…";
});
window.pet.onUpdate("update-downloaded", (v) => {
  updateHintEl.textContent = "新版本 v" + v + " 已下载，可以安装。";
  installUpdateEl.disabled = false;
});
window.pet.onUpdate("update-none", () => {
  updateHintEl.textContent = "已经是最新版喵。";
});
window.pet.onUpdate("update-error", () => {
  updateHintEl.textContent = "检查更新失败喵，稍后再试？";
});

window.pet.onSettings((settings) => paint(settings));

window.pet.getSettings().then(settings => {
  paint(settings);
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.setAttribute("data-ready","")));
}).catch((err) => {
  status("设置读取失败，请重新打开设置窗口。",true);
  console.error(err);
});
