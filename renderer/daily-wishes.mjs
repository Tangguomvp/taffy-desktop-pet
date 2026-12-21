// 心愿卡只由桌宠收到的实际互动推进。设置页读卡不会签到，也不修改养成存档。
export const WISH_KEY = "taffy-daily-wishes-v1";
const activities = {
  body: "轻点衣服", head: "摸头", feed: "喂鱼干", hug: "抱抱", cheek: "碰脸颊", nose: "碰鼻尖",
  hand: "碰爪", highFive: "击掌", hold: "牵手", hair: "理头发", game: "小游戏", outfit: "换装",
  focus: "专注", photo: "拍照", draw: "画画", wave: "挥手",
};
const events = Object.keys(activities);
const levels = ["easy", "normal", "rich"];
const stickers = [
  ["paw", "软软猫爪"], ["heart", "甜心糖"], ["star", "许愿星"], ["ribbon", "小绶带"],
  ["game", "游戏搭档"], ["cards", "默契搭档"], ["cup", "闪亮奖杯"],
];
// 每组至少有一个不需要库存、游戏、分区或其他新开关的选项。
const themes = [
  ["摸摸头或牵手", "head", "hold"],
  ["换装或拍照", "outfit", "photo"],
  ["轻点衣服或击掌", "body", "highFive"],
  ["摸摸头或喂鱼干", "head", "feed"],
  ["换装或完成一局游戏", "outfit", "game"],
  ["轻点衣服或揉脸颊", "body", "cheek"],
  ["摸摸头或抱抱", "head", "hug"],
];

// 取本地日历日期的序号，跨月、跨年和夏令时切换都只相差一天。
function dayNumber(now) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
}

const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
const level = value => levels.includes(value) ? value : "normal";

function load(day, storage) {
  let raw;
  try { raw = JSON.parse((storage ?? globalThis.localStorage).getItem(WISH_KEY)); }
  catch { /* 空白卡 */ }
  const lastStamp = count(raw?.lastStamp);
  const total = Math.min(count(raw?.total), lastStamp);
  const streak = day - lastStamp > 1 ? 0 : Math.min(count(raw?.streak), total);
  const counts = {};
  if (raw?.day === day) {
    for (const id of events) {
      const value = count(raw.counts?.[id]);
      if (value) counts[id] = Math.min(5, value);
    }
  }
  return { day, counts, total, streak, lastStamp, stampedLevel: level(raw?.stampedLevel) };
}

function goalsFor({ day, counts }, difficulty) {
  const values = Object.values(counts);
  const goals = [];
  function add(title, value, target) {
    goals.push({ title, progress: Math.min(value, target), target });
  }
  add("和小菲互动", values.reduce((a, b) => a + b, 0), { easy: 1, normal: 3, rich: 5 }[difficulty]);
  if (difficulty !== "easy") add("尝试不同玩法", values.length, difficulty === "rich" ? 3 : 2);
  if (difficulty === "rich") {
    const [title, a, b] = themes[day % themes.length];
    add(title, counts[a] || counts[b] || 0, 1);
  }
  return goals;
}

export function readWishes(options, { storage, now = new Date() } = {}) {
  const state = load(dayNumber(now), storage);
  const completed = state.lastStamp === state.day;
  const difficulty = completed ? state.stampedLevel : level(options?.wishLevel);
  const goals = goalsFor(state, difficulty);
  const sticker = (state.total - Number(completed)) % stickers.length;
  const tried = Object.keys(state.counts).map(id => activities[id]);
  return { completed, goals, tried, difficulty, sticker, total: state.total, streak: state.streak,
    paused: state.day < state.lastStamp, day: state.day };
}

export function noteWish(type, options, _detail = {}, { storage, now = new Date() } = {}) {
  if (options?.dailyWishes !== true || !events.includes(type)) return null;
  const state = load(dayNumber(now), storage);
  if (state.day <= state.lastStamp) return null;
  state.counts[type] = Math.min(5, (state.counts[type] || 0) + 1);
  const difficulty = level(options.wishLevel);
  const complete = goalsFor(state, difficulty).every(g => g.progress === g.target);
  if (complete) {
    state.stampedLevel = difficulty;
    state.lastStamp = state.day;
    state.streak++;
    state.total++;
  }
  try { (storage ?? globalThis.localStorage).setItem(WISH_KEY, JSON.stringify(state)); }
  catch { return null; }
  if (!complete) return null;
  const [, title] = stickers[(state.total - 1) % stickers.length];
  return { completed: true, line: "今天的心愿达成啦！送你一张「" + title + "」贴纸～" };
}

export function clearWishes(storage) {
  try { (storage ?? globalThis.localStorage).removeItem(WISH_KEY); return true; }
  catch { return false; }
}

function icon(id) {
  return '<svg aria-hidden="true"><use href="./play-art.svg#' + id + '"/></svg>';
}

export function mountWishes(element) {
  element.innerHTML = `
    <details class="wish-sheet">
      <summary>每日心愿卡 <span class="wish-progress" aria-live="polite"></span></summary>
      <div class="wish-content"></div>
      <div class="wish-foot"><span class="wish-days"></span>
        <button type="button" class="wish-remove">清空集章</button>
      </div>
      <div class="wish-confirm" hidden>
        <p>清空心愿进度和全部贴纸？回忆册和养成进度会保留。</p>
        <button type="button" class="wish-cancel">取消</button>
        <button type="button" class="wish-yes">确认清空</button>
      </div>
      <span role="status"></span>
    </details>`;
  const el = name => element.querySelector(".wish-" + name);
  const status = element.querySelector("[role=status]");
  let options, lastDay, timer;

  function paint() {
    const card = readWishes(options);
    lastDay = card.day;
    const filled = card.goals.filter(g => g.progress === g.target).length;
    const done = card.completed;
    const ready = filled === card.goals.length;
    const enabled = options?.dailyWishes;
    const summary = !enabled || card.paused ? "已暂停" : done ? "已盖章" : ready ? "再互动一次" :
      filled + " / " + card.goals.length;
    el("progress").textContent = summary;
    el("days").textContent = "连续 " + card.streak + " 天  ·  累计 " + card.total + " 天";
    el("remove").disabled = !(card.total || card.goals[0].progress);
    const title = stickers[card.sticker][1];
    const changed = done && card.difficulty !== options?.wishLevel;
    const hint = !enabled ? "已暂停集章。开启后继续，已有贴纸会保留。" :
      card.paused ? "本地日期早于上次盖章，恢复日期后再来吧。" :
      done ? "今天收到了「" + title + "」！" + (changed ? "新目标明天生效。" : "明天再来收集吧。") :
      ready ? "新目标已满足，再互动一次就能领贴纸。" :
      "集满送「" + title + "」。试试轻点衣服、左右摸头或换装。";
    const remaining = enabled && card.goals[1]?.progress < card.goals[1]?.target;
    const tried = remaining && card.tried.length ? "<p>已尝试 · " + card.tried.join("、") + "</p>" : "";
    const marks = stickers.map(([id, name], i) => {
      const copies = Math.floor((card.total + stickers.length - 1 - i) / stickers.length);
      const tip = name + " · " + copies + " 张";
      const classes = [copies ? "earned" : "", i === card.sticker ? "today" : ""].join(" ");
      return `<li class="${classes}" title="${tip}" aria-label="${tip}">${icon(id)}</li>`;
    });
    const goals = card.goals.map(g => {
      const reached = g.progress === g.target;
      return `<li class="${reached ? "reached" : ""}"><i aria-hidden="true">${reached ? "✓" : ""}</i>
        <span>${g.title}</span><b>${g.progress} / ${g.target}</b></li>`;
    });
    // DOM 中仅插入固定标题和数字，不使用用户输入、聊天或传入的 detail。
    el("content").innerHTML = `
      <ul class="wish-goals">${goals.join("")}</ul>
      ${tried}
      <ol class="wish-stickers" aria-label="纪念贴纸">${marks.join("")}</ol>
      <p>${hint}</p>`;
  }

  el("remove").onclick = () => {
    status.textContent = "";
    el("confirm").hidden = false;
    el("cancel").focus();
  };
  el("cancel").onclick = () => {
    el("confirm").hidden = true;
    el("remove").focus();
  };
  el("yes").onclick = () => {
    el("confirm").hidden = true;
    status.textContent = clearWishes() ? "集章记录已清空。" : "清空失败，请稍后重试。";
    paint();
    el("sheet").querySelector("summary").focus();
  };
  el("sheet").ontoggle = () => {
    el("confirm").hidden = true;
    if (el("sheet").open) paint();
  };
  window.addEventListener("storage", e => {
    if (e.key === WISH_KEY || e.key === null) {
      status.textContent = "";
      paint();
    }
  });
  function refreshDay() {
    const now = new Date();
    if (lastDay !== dayNumber(now)) paint();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    clearTimeout(timer);
    timer = setTimeout(refreshDay, next - now + 100);
  }
  window.addEventListener("focus", refreshDay);
  refreshDay();
  return next => { options = next; paint(); };
}
