// 只有桌宠窗口写入，设置窗口通过 storage 事件读进度。计时中不逐秒写盘。
export const FOCUS_KEY = "taffy-focus-v1";
const minute = 60000;
const kinds = ["water","look","stretch"];
const dateId = now => new Date(now).toDateString();
export const breakCues = {
  water: ["offer", "陪小菲一起喝口水吧，咕嘟咕嘟～"],
  look: ["lookAround", "一起看看窗外吧，你那边的天空是什么颜色呀？"],
  stretch: ["balance", "小飞机准备好啦！一起松松肩膀吧～"],
};

export function readFocus(storage = globalThis.localStorage) {
  let data;
  try { data = JSON.parse(storage.getItem(FOCUS_KEY)); } catch { /* 首次启动或损坏 */ }
  const valid = [5,15,25,45,60].includes(data?.minutes);
  const minutes = valid ? data.minutes : 0;
  const end = valid && Number.isSafeInteger(data.end) && data.end > 0 ? data.end : 0;
  const paused = valid && !end && data.paused > 0 && data.paused <= minutes*minute &&
    Number.isFinite(data.paused) ? data.paused : 0;
  return {
    minutes, end, paused,
    date:typeof data?.date === "string" ? data.date : "",
    count:Number.isSafeInteger(data?.count) && data.count > 0 ? data.count : 0,
  };
}

export function focusView(state, now = Date.now()) {
  const total = state.minutes * minute;
  const left = state.paused || (state.end ? Math.max(0, Math.min(total, state.end - now)) : 0);
  const seconds = Math.ceil(left / 1000);
  const pad = n => String(n).padStart(2, "0");
  return {
    active:!!(state.end || state.paused), paused:!!state.paused,
    label:pad(Math.floor(seconds/60)) + ":" + pad(seconds%60),
    percent:total ? Math.round(100 * (total-left) / total) : 0,
    today:state.date === dateId(now) ? state.count : 0,
  };
}

export function createDayClock({ now = Date.now, storage = globalThis.localStorage } = {}) {
  const state = readFocus(storage);
  let options = {}, nextBreak = Infinity, cursor = 0, finished = 0;
  const save = () => {
    try { storage.setItem(FOCUS_KEY, JSON.stringify(state)); } catch { /* 仍允许本次计时 */ }
  };
  const resetBreak = () => {
    nextBreak = options.breakReminder ? now() + Number(options.breakEvery)*minute : Infinity;
  };
  function clear() {
    state.end = state.paused = state.minutes = 0;
    resetBreak();
    save();
  }
  function settle() {
    if (!state.end || now() < state.end) return;
    const date = dateId(state.end);
    state.count = state.date === date ? state.count + 1 : 1;
    state.date = date;
    finished = state.minutes;
    clear();
  }
  return {
    configure(next) {
      const reschedule = next.breakEvery !== options.breakEvery || next.breakReminder !== options.breakReminder ||
        next.breakKind !== options.breakKind;
      options = next;
      if (!next.focusTimer) {
        finished = 0;
        if (state.end || state.paused) clear();
      }
      if (reschedule) resetBreak();
    },
    get quiet() { return !!state.end; },
    view() { return focusView(state,now()); },
    command(op) {
      if (!options.focusTimer) return false;
      settle();
      if (op === "stop") {
        if (!state.end && !state.paused) return false;
        clear();
        return true;
      }
      if (op !== "toggle" || finished) return false;
      if (state.end) {
        state.paused = Math.max(1, Math.min(state.minutes*minute, state.end - now()));
        state.end = 0;
      } else {
        if (!state.paused) state.minutes = Number(options.focusLength);
        state.end = now() + (state.paused || state.minutes * minute);
        state.paused = 0;
      }
      resetBreak();
      save();
      return true;
    },
    poll(available) {
      settle();
      if (!available) return null;
      if (finished) {
        const minutes = finished;
        finished = 0;
        return { type:"focus", minutes, action:"cheer", line:minutes + " 分钟完成啦，小菲给你盖个爪印！" };
      }
      if (state.end || !options.breakReminder || now() < nextBreak) return null;
      resetBreak();
      const mode = options.breakKind === "rotate" ? kinds[cursor++ % kinds.length] : options.breakKind;
      const [action,line] = breakCues[mode];
      return { type:"break", action, line };
    },
  };
}
