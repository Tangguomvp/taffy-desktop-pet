import { newWish, visitClock } from "./affection.mjs";
import { VISIT_SPEEDS } from "./play-options.mjs";

// 与骨骼、窗口 IPC 分开。只有当前这一趟可以处理异步的计划和移动回执。
export function createVisits({ read, plan, blocked, move, stop, prompt, hide, random }) {
  const clock = visitClock(random);
  let mode = "come", pace = "normal", trip = null, previous = null;
  let options = { hugPace: "normal", bondCling: true };
  const asking = () => trip?.phase === "asking" ? trip.wish : null;
  const moving = () => trip?.phase === "going" || trip?.phase === "back";
  function arm(now) {
    if (mode !== "off" && !trip) clock.arm(now, read(), pace, options);
  }
  function cancel(now, rest = 0) {
    if (trip) {
      if (moving()) stop();
      hide();
      trip = null;
    }
    clock.stop(now, rest);
  }
  function configure(value, now, frequency, preferences = options) {
    const next = ["come", "stay", "off"].includes(value) ? value : mode;
    const rate = Object.hasOwn(VISIT_SPEEDS, frequency) ? frequency : pace;
    const { hugPace = "normal", bondCling = true } = preferences;
    const changed = pace !== rate || options.bondCling !== bondCling;
    pace = rate;
    options = { hugPace, bondCling };
    if (next !== mode) {
      cancel(now);
      mode = next;
    } else if (hugPace === "off" && asking()?.type === "hug" && !trip.requested) {
      // 关闭主动求抱后等动作结束再原路返回，其他邀请照常。
      rest(now, 0, true);
      return;
    } else {
      // 调频只重排还没出发的邀请，保留正在进行的互动和被婉拒后的安静期。
      if (!changed || trip || !Number.isFinite(clock.due)) return;
      clock.stop(now);
    }
    arm(now);
  }
  function leg(run, phase, dx, now) {
    run.phase = phase;
    run.remaining = Math.abs(dx);
    run.until = now + 12500;
    move(Math.sign(dx), now);
  }
  function arrive(run, now) {
    if (moving()) stop();
    if (run.phase === "back") {
      trip = null;
      if (run.rearm) arm(now);
      return;
    }
    run.phase = "arrived";
    run.until = now + (run.offset ? 320 : 0);
  }
  function moved(run, result, now) {
    if (trip !== run || !moving()) return;
    if (!Number.isFinite(result?.movedX) || Math.abs(result.movedX) > run.remaining) {
      cancel(now);
      arm(now);
      return;
    }
    run.offset += result.movedX;
    run.remaining -= Math.abs(result.movedX);
    if (!run.remaining || result.hitEdge || !result.movedX) arrive(run, now);
  }
  function rest(now, pause, rearm) {
    hide();
    trip.phase = "rest";
    trip.rearm = rearm;
    trip.until = now + pause;
    clock.stop(now, rearm ? 0 : 90000);
  }
  function finish(now, answered) {
    if (asking()) rest(now, answered ? 3300 : 800, answered);
  }
  async function begin(requested) {
    if (mode === "off" || trip) return;
    const run = trip = { phase: "planning", offset: 0, requested };
    let dx;
    try { dx = await plan(mode === "come", !!requested); } catch { dx = null; }
    if (run !== trip) return;
    const now = performance.now();
    if (!Number.isFinite(dx) || blocked(!!requested)) {
      trip = null;
      if (requested) arm(now);
      clock.postpone(now);
      return;
    }
    clock.stop(now);
    if (dx) leg(run, "going", dx, now);
    else arrive(run, now);
  }
  function tick(now, idleMs) {
    if (!trip) {
      if (clock.ready(now, idleMs, false) && !blocked(false)) begin(null);
      return;
    }
    const run = trip;
    if (run.phase === "planning" || now < run.until) return;
    if (moving()) { cancel(now); arm(now); return; }
    if (run.phase === "arrived") {
      run.wish = previous = newWish(read(), previous, run.requested, random, options);
      run.phase = "asking";
      run.until = now + run.wish.wait;
      prompt(run.wish, now);
    } else if (run.phase === "asking") {
      finish(now, false);
    } else if (run.phase === "rest") {
      if (blocked(true)) return;
      if (run.offset) leg(run, "back", -run.offset, now);
      else {
        trip = null;
        if (run.rearm) arm(now);
      }
    }
  }
  return {
    configure, arm, cancel, begin, tick, asking, finish, moved,
    get enabled() { return mode !== "off"; },
    get current() { return trip; },
    get route() { return moving() ? trip : null; },
    get due() { return clock.due; },
  };
}
