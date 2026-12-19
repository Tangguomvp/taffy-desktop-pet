import test from "node:test";
import assert from "node:assert/strict";
import { ASLEEP_AFTER_MS, DROWSY_AFTER_MS, createEyeRub, stepSleep } from "../renderer/sleep.mjs";

const start = DROWSY_AFTER_MS;

test("刚犯困时只揉一次，悬停、动作中断、设置切换和时间抖动都不会重播", () => {
  const { shouldStart } = createEyeRub();
  assert.equal(shouldStart({ idleMs: start - 1 }), false);
  assert.equal(shouldStart({ idleMs: start }), true);
  assert.equal(shouldStart({ idleMs: start + 1, busy: true }), false);
  assert.equal(shouldStart({ idleMs: start + 2, enabled: false }), false);
  for (const idleMs of [start - 2, start, start + 100, start + 59_999]) {
    assert.equal(shouldStart({ idleMs }), false);
  }
});

test("等到空闲再揉，关闭时不触发，错过第一分钟就不补播", () => {
  const { shouldStart } = createEyeRub();
  assert.equal(shouldStart({ idleMs: start, enabled: false }), false);
  assert.equal(shouldStart({ idleMs: start + 1000, busy: true }), false);
  assert.equal(shouldStart({ idleMs: start + 59_999 }), true);
  for (const idleMs of [start + 60_000, ASLEEP_AFTER_MS - 1, ASLEEP_AFTER_MS]) {
    const late = createEyeRub();
    assert.equal(late.shouldStart({ idleMs: start, busy: true }), false);
    assert.equal(late.shouldStart({ idleMs }), false);
    assert.equal(late.shouldStart({ idleMs: start + 59_999 }), false);
  }
});

test("无效计时不重置，真正互动后下次犯困还能揉眼", () => {
  const { shouldStart, reset } = createEyeRub();
  assert.equal(shouldStart({ idleMs: start }), true);
  for (const idleMs of [NaN, Infinity, -1, undefined, null]) {
    assert.equal(shouldStart({ idleMs }), false);
  }
  assert.equal(shouldStart({ idleMs: start }), false);
  assert.equal(shouldStart({ idleMs: 16, busy: true, enabled: false }), false);
  assert.equal(shouldStart({ idleMs: start }), true);
  reset();
  assert.equal(shouldStart({ idleMs: start }), true);
});

test("揉眼动作暂时占用手势通道，原有的六分钟入睡时间不变", () => {
  const { shouldStart } = createEyeRub();
  const starts = [];
  let sleep;
  for (let idleMs = 0; idleMs <= ASLEEP_AFTER_MS; idleMs += 1000) {
    const busy = starts.length > 0 && idleMs < starts.at(-1) + 4000;
    if (shouldStart({ idleMs, busy })) starts.push(idleMs);
    sleep = stepSleep(sleep, { idleMs, busy, dt: 1 });
    if (idleMs === start + 4000) assert.equal(sleep.stage, "drowsy");
  }
  assert.deepEqual(starts, [start]);
  assert.equal(sleep.stage, "asleep");
});
