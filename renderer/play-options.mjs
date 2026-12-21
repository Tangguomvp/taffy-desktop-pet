// 主进程、设置面板和游乐屋共用同一份玩法清单。偏好与养成存档分开保存。
import { DAY_SWITCHES, DAY_CHOICES, DAY_DEFAULTS } from "./day-options.mjs";
export const GAMES = Object.freeze({
  stars: "接星星", memory: "默契记忆", rps: "猜拳对决", fishing: "池塘钓鱼", rhythm: "猫爪节拍",
});
export const GAME_IDS = Object.keys(GAMES);
export const DIFFICULTIES = Object.freeze({ easy: "轻松", normal: "标准", hard: "挑战" });
export const VISIT_SPEEDS = Object.freeze({ quiet: "偶尔", normal: "平常", often: "黏人" });
export const AFFECTION_RATES = Object.freeze({ off: "关闭", normal: "偶尔", often: "经常" });

export const COMPANION_CHOICES = Object.freeze({
  handDelay: { short: "0.35 秒", normal: "0.65 秒", long: "1 秒" },
  seatDelay: { soon: "25 秒", normal: "1 分钟", late: "2 分钟" },
  seatSwing: { still: "安静坐着", gentle: "轻轻晃脚", lively: "欢快晃脚" },
  touchScale: { precise: "精准", normal: "标准", wide: "宽松" },
  personality: { off: "关闭", gentle: "温柔", clingy: "黏人", shy: "害羞", lively: "活泼", lazy: "慵懒" },
  emotionStrength: { soft: "含蓄", normal: "自然", rich: "丰富" },
  memoryMode: { milestones: "只记里程碑", daily: "也记日常" },
});

// 保存关闭的项目。总开关不清空单项偏好，升级时也能直接看到新加的玩法。
export function playPatch(input = {}) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const key of ["gamesEnabled", "eyeRub", "bondCling", "handHold", "autoSeat", "touchZones", "memories", ...DAY_SWITCHES]) {
    if (typeof input[key] === "boolean") out[key] = input[key];
  }
  if (Array.isArray(input.hiddenGames) && input.hiddenGames.every(id => typeof id === "string")) {
    out.hiddenGames = GAME_IDS.filter(id => input.hiddenGames.includes(id));
  }
  if (typeof input.gameDifficulty === "string" && Object.hasOwn(DIFFICULTIES, input.gameDifficulty)) {
    out.gameDifficulty = input.gameDifficulty;
  }
  if (typeof input.visitPace === "string" && Object.hasOwn(VISIT_SPEEDS, input.visitPace)) {
    out.visitPace = input.visitPace;
  }
  for (const key of ["hugPace", "kissPace"]) {
    if (typeof input[key] === "string" && Object.hasOwn(AFFECTION_RATES, input[key])) out[key] = input[key];
  }
  for (const [key, choices] of Object.entries({ ...COMPANION_CHOICES, ...DAY_CHOICES })) {
    if (typeof input[key] === "string" && Object.hasOwn(choices, input[key])) out[key] = input[key];
  }
  return out;
}

export function playOptions(saved) {
  return {
    gamesEnabled: true, hiddenGames: [], gameDifficulty: "normal",
    visitPace: "normal", hugPace: "normal", kissPace: "normal", eyeRub: true, bondCling: true,
    handHold: true, handDelay: "normal", autoSeat: true, seatDelay: "normal", seatSwing: "gentle",
    touchZones: true, touchScale: "normal", personality: "gentle", emotionStrength: "normal",
    memories: true, memoryMode: "daily",
    ...DAY_DEFAULTS, ...playPatch(saved),
  };
}

export function enabledGames(options) {
  return options.gamesEnabled ? GAME_IDS.filter(id => !options.hiddenGames.includes(id)) : [];
}

export function chooseGame(options, previous, random = Math.random) {
  const games = enabledGames(options);
  const choices = games.length > 1 ? games.filter(id => id !== previous) : games;
  return choices[Math.floor(random() * choices.length)] ?? null;
}
