// 打瞌睡 / 睡觉的状态判断。纯函数，可单测。
//
// 三个状态：
//   awake  —— 正常
//   drowsy —— 放着不管 3 分钟：眼皮沉、头慢慢往下掉、呼吸变慢
//   asleep —— 6 分钟：眼睛闭上、呼吸更慢更深、不再自己动
//
// 任何互动都会把 lastInteract 刷新，于是 idleMs 归零、状态回到 awake，
// 混合权重再用一阶平滑降下去 —— 所以"醒"是渐变的，不是瞬间睁眼。

export const DROWSY_AFTER_MS = 3 * 60 * 1000;
export const ASLEEP_AFTER_MS = 6 * 60 * 1000;
// 困下去用 5 秒的时间常数（像慢慢合眼），醒来用 0.5 秒（点了就是点了，
// 拖两三秒才醒会显得反应迟钝）。
export const FALL_TAU_SECONDS = 5;
export const WAKE_TAU_SECONDS = 0.5;

export const SLEEP_STAGES = ["awake", "drowsy", "asleep"];

// busy = 正在做别的事（动作/说话/菜单/拖动/悬停），这时候不该犯困
export function sleepStageFor(idleMs, { busy = false, enabled = true } = {}) {
  if (!enabled || busy) return "awake";
  if (!Number.isFinite(idleMs) || idleMs < 0) return "awake";
  if (idleMs >= ASLEEP_AFTER_MS) return "asleep";
  if (idleMs >= DROWSY_AFTER_MS) return "drowsy";
  return "awake";
}

// 目标混合值：睡着 1、犯困 0.55、醒着 0
export function sleepTarget(stage) {
  if (stage === "asleep") return 1;
  if (stage === "drowsy") return 0.55;
  return 0;
}

// 一阶平滑（和 pet.js 里其它 blend 同一套路）。dt 单位秒，tau 单位秒。
export function approachBlend(current, target, dt, tau = WAKE_TAU_SECONDS) {
  const step = Math.max(0, Number(dt) || 0);
  const safeTau = Math.max(1e-4, Number(tau) || WAKE_TAU_SECONDS);
  const from = Number.isFinite(current) ? current : 0;
  const to = Number.isFinite(target) ? target : 0;
  const k = 1 - Math.exp(-step / safeTau);
  return from + (to - from) * k;
}

// 推进一帧：状态机 + 权重平滑 + 眼皮，合成一步。pet.js 每帧只调它一个，
// 单元测试也用同一个函数跑满 7 分钟的模拟，两边不会漂。
export function stepSleep(state, { idleMs = 0, busy = false, enabled = true, dt = 0 } = {}) {
  const previous = Number.isFinite(state && state.blend) ? state.blend : 0;
  const stage = sleepStageFor(idleMs, { busy, enabled });
  const target = sleepTarget(stage);
  const tau = target > previous ? FALL_TAU_SECONDS : WAKE_TAU_SECONDS;
  let blend = approachBlend(previous, target, dt, tau);
  if (blend < 0.001) blend = 0;
  return { stage, target, blend, eyesShut: eyeCloseAmount(blend) };
}

// 眼睛闭到什么程度。只由 blend 决定（不看 stage）——stage 一有互动就立刻变回 awake，
// 如果眼睛跟着 stage 走，被叫醒的那一帧会"啪"地睁开。跟着 blend 才是慢慢睁眼。
//   0.55（犯困）→ 0.41，1（睡着）→ 1，0.2 以下完全不闭
export function eyeCloseAmount(blend = 0) {
  const b = Math.min(1, Math.max(0, Number(blend) || 0));
  const x = Math.min(1, Math.max(0, (b - 0.2) / 0.8));
  return x * x * (3 - 2 * x);
}

// 每次犯困只揉一次眼睛。头一分钟允许等其他动作结束，错过就让她安心睡。
const RUB_WINDOW_MS = 60_000;

export function createEyeRub() {
  let spent = false;

  function reset() {
    spent = false;
  }

  function shouldStart({ idleMs, busy = false, enabled = true } = {}) {
    if (!Number.isFinite(idleMs) || idleMs < 0) return false;
    // 真正的互动会把空闲计时归零。悬停、揉眼本身也会短暂变回 awake，
    // 所以仅在计时回到第一分钟时重新允许触发，避免在犯困边界反复播放。
    if (idleMs < 60_000) reset();
    if (idleMs >= DROWSY_AFTER_MS + RUB_WINDOW_MS) spent = true;
    if (spent || sleepStageFor(idleMs, { busy, enabled }) !== "drowsy") return false;
    spent = true;
    return true;
  }

  return { shouldStart, reset };
}
