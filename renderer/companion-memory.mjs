import { GAMES, parseSave } from "./play-state.mjs";
import { BUILTIN_OUTFITS } from "./wardrobe.mjs";

export const MEMORY_KEY = "taffy-companion-memory-v1";

const outfits = Object.fromEntries(BUILTIN_OUTFITS.map(({ id, name }) => [id, name]));
const moments = {
  head: ["摸头", "第一次摸摸头", "耳朵尖还记得手心的温度。", "tilt"],
  body: ["逗玩", "第一次逗小菲", "被你找到痒痒肉啦！", "kittenPaws"],
  hug: ["抱抱", "第一次抱抱", "抱在一起的时候，暖烘烘的。", "askHug"],
  hold: ["牵手", "第一次牵手", "小指勾一勾，明天也要见面哦。", "pinkyPromise"],
  cheek: ["碰脸颊", "脸颊软软", "轻轻碰一下，脸就红啦。", "touch"],
  nose: ["碰鼻尖", "碰到小鼻尖", "鼻子痒痒的，差一点打喷嚏！", "sneeze"],
  hair: ["理头发", "发梢的秘密", "翘起来的那一缕也被你发现啦。", "tilt"],
  hand: ["碰爪", "第一次碰爪", "把小肉垫给你看一眼～", "kittenPaws"],
  highFive: ["击掌", "第一次击掌", "啪！两个手掌刚好碰到啦。", "highFive"],
  feed: ["喂食", "第一条小鱼干", "还记得第一口，脆脆的好香呀！", "nod"],
  kiss: ["飞吻", "第一枚飞吻", "那颗飞出去的小心心，你接住了吗？", "blowKiss"],
  seat: ["坐坐", "找到了小座位", "靠着你坐一会儿，看看外面的风景。", "balance"],
};
const wishTypes = ["head", "hug", "feed"];
const eventIds = [...Object.keys(moments), "outfit", "game"];
const milestones = {
  returnedHug: ["你接住了我", "第一次伸手要抱抱，你真的抱住我啦！", "doubleHeart"],
};
for (const [id, [, ...entry]] of Object.entries(moments)) milestones[id] = entry;
for (const n of [1, 7, 30, 100, 365, 730, 1000]) {
  milestones["day" + n] = n === 1 ? ["回忆册的第一页", "从今天起，一起收集小小的开心吧。", "wave"]
    : ["相伴 " + n + " 天", "攒了 " + n + " 天的陪伴，送你一颗大大的心。", "doubleHeart"];
}
for (const [id, name] of Object.entries(GAMES)) {
  milestones[id] = ["初玩" + name, "一起玩了「" + name + "」，还想再玩一局～", "peace"];
  milestones["win-" + id] = [name + "首胜", "第一次赢下「" + name + "」，击掌庆祝！", "cheer"];
}
for (const [id, name] of Object.entries(outfits)) {
  milestones["wear-" + id] = ["初次换上" + name, "你挑的「" + name + "」，好看吗？", "curtsy"];
}

const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
const dateId = v => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) ? v : "";
const counters = (ids, source) => Object.fromEntries(ids.map(id => [id, count(source?.[id])]));
const recentLimit = 8;
const diaryLimit = 30;

function dayOf(date) {
  const pad = n => String(n).padStart(2, "0");
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}

// 只保存白名单事件和本地日期。文本及回放动作从内置清单生成，不写对话、窗口名或文件路径。
function load(storage) {
  let data;
  try { data = JSON.parse((storage ?? globalThis.localStorage).getItem(MEMORY_KEY)); }
  catch { /* 首次使用、浏览器禁用存储或内容损坏。 */ }
  const state = {
    days: count(data?.days), lastDay: dateId(data?.lastDay),
    counts: counters(eventIds, data?.counts),
    outfits: counters(Object.keys(outfits), data?.outfits),
    games: counters(Object.keys(GAMES), data?.games),
    recent: Array.isArray(data?.recent) ? data.recent.filter(id => wishTypes.includes(id)).slice(0, recentLimit) : [],
    firsts: {}, diary: [],
  };
  // 同一天内保留写入顺序，不需要保存更细的时间戳。
  for (const [id, date] of Object.entries(data?.firsts ?? {})) {
    if (Object.hasOwn(milestones, id) && dateId(date)) state.firsts[id] = date;
  }
  if (Array.isArray(data?.diary)) {
    for (const row of data.diary.slice(0, diaryLimit)) {
      if (dateId(row?.date) && typeof row.type === "string" && Object.hasOwn(moments, row.type) && count(row.total)) {
        state.diary.push({ date: row.date, type: row.type, total: row.total });
      }
    }
  }
  return state;
}

function firstEntry(id, date) {
  const [title, line, action] = milestones[id];
  return { id, date, title, line, action };
}

function dailyEntry({ date, type, total }) {
  const [name, , , action] = moments[type];
  return {
    id: "daily-" + date, date, title: "陪伴小记 · " + name,
    line: "这天一起互动了 " + total + " 次，最后是" + name + "～", action,
  };
}

function favoriteOf(ids, stats) {
  let best = "";
  for (const id of ids) if (stats[id] > (stats[best] ?? 0)) best = id;
  return best;
}

export function readMemories(storage) {
  const { days, counts, games, outfits: worn, recent, firsts, diary } = load(storage);
  const favoriteId = favoriteOf(Object.keys(moments), counts);
  const favoriteGameId = favoriteOf(Object.keys(games), games);
  const favoriteOutfitId = favoriteOf(Object.keys(worn), worn);
  // 近期而非终身偏好参与主动邀请；同票时取最近一次，只有一次时不改变概率。
  const votes = counters(wishTypes);
  for (const id of recent) votes[id]++;
  const wish = favoriteOf(recent, votes);
  const entries = [
    ...diary.map(dailyEntry),
    ...Object.entries(firsts).map(([id, date]) => firstEntry(id, date)).reverse(),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return {
    days, counts, entries, favoriteWish: votes[wish] >= 2 ? wish : "",
    favoriteId, favorite: moments[favoriteId]?.[0] ?? "",
    favoriteGameId, favoriteGame: GAMES[favoriteGameId] ?? "",
    favoriteOutfitId, favoriteOutfit: outfits[favoriteOutfitId] ?? "",
  };
}

function recall(type, state, detail) {
  if (type === "day" && state.days > 1 && (state.days === 2 || state.days % 5 === 0)) {
    return "今天是我们一起度过的第 " + state.days + " 天啦！";
  }
  if (type === "outfit" && state.outfits[detail.outfit] % 3 === 0) {
    return "又是「" + outfits[detail.outfit] + "」，我就知道你喜欢这套～";
  }
  if (type === "game" && state.games[detail.game] % 5 === 0) {
    return "「" + GAMES[detail.game] + "」已经一起玩了 " + state.games[detail.game] + " 局啦！";
  }
  if (state.counts[type] % 5 === 0) {
    return { head: "你一伸手，我就知道是要摸摸头～", feed: "每次你喂的鱼干都特别香！",
      hug: "又是熟悉的抱抱，暖暖的～", hold: "跟第一次牵手一样，刚好握住你。" }[type] ?? "";
  }
  return "";
}

export function remember(type, options, detail = {}, { storage, now = new Date() } = {}) {
  if (options?.memories !== true || !(type === "day" || eventIds.includes(type))) return null;
  if (type === "outfit" && !(typeof detail.outfit === "string" && Object.hasOwn(outfits, detail.outfit))) return null;
  if (type === "game" && !(typeof detail.game === "string" && Object.hasOwn(GAMES, detail.game))) return null;

  const state = load(storage);
  const date = dayOf(now);
  let entry = null;
  function mark(id) {
    if (Object.hasOwn(milestones, id) && !state.firsts[id]) {
      state.firsts[id] = date;
      entry = firstEntry(id, date);
    }
  }
  if (date > state.lastDay) {
    state.days++;
    state.lastDay = date;
    mark("day" + state.days);
  } else if (type === "day") return null;

  if (type !== "day") state.counts[type]++;
  if (type === "outfit") {
    state.outfits[detail.outfit]++;
    mark("wear-" + detail.outfit);
  } else if (type === "game") {
    state.games[detail.game]++;
    mark(detail.game);
    if (detail.won === true) mark("win-" + detail.game);
  } else if (type !== "day") {
    if (wishTypes.includes(type)) state.recent = [type, ...state.recent].slice(0, recentLimit);
    if (type === "hug" && detail.requested) {
      // 第一次抱抱恰好也是回应邀请时只写一条。
      mark("returnedHug");
    } else if (state.counts[type] === 1) mark(type);
    if (options.memoryMode === "daily") {
      const previous = state.diary.find(row => row.date === date);
      const row = { date, type, total: (previous?.total ?? 0) + 1 };
      state.diary = [row, ...state.diary.filter(item => item !== previous)].slice(0, diaryLimit);
      entry ??= dailyEntry(row);
    }
  }

  try { (storage ?? globalThis.localStorage).setItem(MEMORY_KEY, JSON.stringify(state)); }
  catch { return null; }
  return { line: recall(type, state, detail), entry };
}

export function clearMemories(storage) {
  try {
    (storage ?? globalThis.localStorage).removeItem(MEMORY_KEY);
    return true;
  } catch { return false; }
}

// storage 事件也包含摸头、投喂、重置存档。只有恰好一场结算才计入回忆。
export function gameEvent(before, after) {
  const prev = typeof before === "string" || !before ? parseSave(before) : before;
  const next = typeof after === "string" || !after ? parseSave(after) : after;
  const changed = Object.keys(GAMES).filter(id => prev[id]?.plays !== next[id]?.plays);
  if (changed.length !== 1) return null;
  const game = changed[0];
  const delta = next[game]?.wins - prev[game]?.wins;
  if (next[game]?.plays - prev[game]?.plays !== 1 || (delta !== 0 && delta !== 1)) return null;
  return { type: "game", game, won: delta === 1 };
}
