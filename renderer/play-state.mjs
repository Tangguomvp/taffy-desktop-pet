import { GAMES, GAME_IDS } from "./play-options.mjs";
export { GAMES };

// 桌宠和游乐屋共用同一份存档。只在成功互动或完整结算时写入。
export const SAVE_KEY = "taffy-play-v1";
const WISH_KEY = "taffy-live-wish";
// 仅供已打开的游乐屋识别桌面的心愿。过期即失效，不写进养成存档。
export function announceWish(wish) {
  if (wish) localStorage.setItem(WISH_KEY, JSON.stringify({ type:wish.type, expires: Date.now() + wish.wait }));
  else localStorage.removeItem(WISH_KEY);
}
export function isRequested(type) {
  try {
    const wish = JSON.parse(localStorage.getItem(WISH_KEY));
    return wish?.type === type && Date.now() < wish.expires;
  } catch { return false; }
}
export const LEVELS = [
  { at: 0, name: "初见" },
  { at: 6, name: "好朋友", trick: "猫爪贴贴", steps: [
    ["kittenPaws", "伸出手，准备接住小猫爪！"], ["highFive", "啪！碰到你啦～"],
  ] },
  { at: 18, name: "小默契", trick: "拉钩约定", steps: [
    ["pinkyPromise", "拉钩钩，明天也要来玩喵～"], ["singleHeart", "给约定盖个心形印章！"],
  ] },
  { at: 36, name: "最佳拍档", trick: "星光舞会", steps: [
    ["twinkle", "一颗，两颗……星星亮起来啦！"], ["dance", "跟着小菲一起摇呀摇～"], ["peace", "最后一起定个格，耶！"],
  ] },
  { at: 60, name: "心有灵犀", trick: "心动连击", steps: [
    ["peekaboo", "猜猜小菲藏了什么？"], ["singleHeart", "这颗小小的心给你～"], ["doubleHeart", "还有一颗大大的！"],
  ] },
];
export const BADGES = [
  ["fish", "开饭啦", "喂 1 次小鱼干", s => s.feeds >= 1],
  ["paw", "摸头高手", "摸头 5 次", s => s.pats >= 5],
  ["star", "摘星能手", "接星星通关", s => s.stars.wins > 0],
  ["cards", "心有默契", "记忆挑战通关", s => s.memory.wins > 0],
  ["cup", "猜拳冠军", "赢得猜拳对决", s => s.rps.wins > 0],
  ["game", "全能玩家", "体验任意 3 种游戏", s => GAME_IDS.filter(k => s[k].plays > 0).length >= 3],
  ["heart", "最佳拍档", "亲密度达到 36", s => s.bond >= 36],
  ["ribbon", "常来玩呀", "完成 10 场游戏", s => totalGames(s) >= 10],
  ["fishing", "钓鱼达人", "池塘钓鱼通关", s => s.fishing.wins > 0],
  ["rhythm", "节拍高手", "猫爪节拍通关", s => s.rhythm.wins > 0],
];
export const totalGames = s => GAME_IDS.reduce((sum, id) => sum + s[id].plays, 0);
export const levelOf = s => LEVELS.findLastIndex(l => s.bond >= l.at);
export const earned = s => BADGES.filter(b => b[3](s));
const count = (v, fallback = 0) => Number.isSafeInteger(v) && v >= 0 ? v : fallback;
export function parseSave(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { /* 新存档 */ }
  const state = {
    bond: count(data?.bond), snacks: count(data?.snacks, 3), pats: count(data?.pats),
    feeds: count(data?.feeds), lastCare: count(data?.lastCare),
  };
  for (const k of Object.keys(GAMES)) {
    const game = data?.[k];
    const plays = count(game?.plays);
    state[k] = { plays, wins: Math.min(plays, count(game?.wins)), best: count(game?.best) };
  }
  return state;
}
export function advance(state, type, result, now = Date.now()) {
  const next = { ...state };
  let record = false;
  if (Object.hasOwn(GAMES, type)) {
    const { plays, wins, best } = state[type];
    const score = count(result.score);
    record = score > best;
    next[type] = { plays: plays + 1, wins: wins + (result.won ? 1 : 0), best: Math.max(score, best) };
    next.bond += result.won ? 6 : 3;
    next.snacks += result.won ? 2 : 1;
  } else {
    if (!["head", "body", "feed"].includes(type)) throw new RangeError(type);
    if (type === "feed" && !state.snacks) return { state, reason: "小鱼干吃光啦，玩一局就有喵！" };
    const age = now - state.lastCare;
    if (state.lastCare && age >= 0 && age < 1800) return { state, reason: "等一下下嘛～" };
    next.lastCare = now;
    if (type === "feed") { next.snacks--; next.feeds++; }
    if (type === "head") next.pats++;
    next.bond += type === "feed" ? 3 : 1;
    if (result?.requested && type !== "body") next.bond++;
  }
  return {
    state: next, record, bond: next.bond - state.bond, snacks: next.snacks - state.snacks,
    badges: earned(next).filter(b => !b[3](state)),
    unlock: levelOf(next) > levelOf(state) ? LEVELS[levelOf(next)] : null,
  };
}
export const readSave = () => parseSave(localStorage.getItem(SAVE_KEY));
export function interact(type, result) {
  const update = advance(readSave(), type, result);
  if (!update.reason) localStorage.setItem(SAVE_KEY, JSON.stringify(update.state));
  return update;
}

const reactions = {
  head: [["tilt", "耳朵也要摸一摸喵～"], ["touch", "呼噜呼噜，好舒服呀。"], ["singleHeart", "嘿嘿，送你一颗小心心！"]],
  body: [["kittenPaws", "挠我痒痒？小心猫猫反击！"], ["peekaboo", "躲起来！这下戳不到了吧～"], ["highFive", "来，碰个爪！"]],
  feed: [["nod", "啊呜！这条好香喵～"], ["cheer", "小鱼干万岁！"], ["doubleHeart", "肚子和心都满满的喵～"]],
};
const last = {};
export function reaction(type) {
  const options = reactions[type].filter(r => r !== last[type]);
  return last[type] = options[Math.floor(Math.random() * options.length)];
}

// 连续左右轻抚，按投影后头部半径归一化。路过、抖动和拖拽都不算。
export function createStrokeTracker() {
  let start = 0, end = 0, direction = 0, turns = 0, since = 0, lastMove = null, until = 0;
  return (x, now) => {
    if (x == null || now < until) { lastMove = null; return false; }
    if (lastMove == null || now - lastMove > 700 || now - since > 2300) {
      since = now;
      start = end = x;
      direction = turns = 0;
    }
    lastMove = now;
    if (!direction && Math.abs(x - start) >= 0.42) direction = Math.sign(x - start);
    if (direction * (x - end) > 0) end = x;
    if (direction * (end - x) >= 0.42) {
      direction *= -1;
      end = x;
      if (++turns >= 2) { until = now + 4000; lastMove = null; return true; }
    }
    return false;
  };
}
