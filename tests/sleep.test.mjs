import test from "node:test";
import assert from "node:assert/strict";

import {
  ASLEEP_AFTER_MS,
  DROWSY_AFTER_MS,
  FALL_TAU_SECONDS,
  SLEEP_STAGES,
  WAKE_TAU_SECONDS,
  approachBlend,
  eyeCloseAmount,
  sleepStageFor,
  sleepTarget,
  stepSleep,
} from "../renderer/sleep.mjs";
import { sampleIdleMotion, sampleRestMotion, sampleSleepMotion } from "../renderer/motion.mjs";

// 打瞌睡 / 睡觉不是一个"动作"，是一个持续状态：
//   1. 什么时候困、什么时候睡着，必须是可断言的时间阈值
//   2. 状态切换那一帧不能跳（权重平滑，眼皮跟着权重走）
//   3. 睡着时的姿态曲线要连续、幅度小（它要挂机挂一整晚）
//   4. 被叫醒要快，但也不能一帧睁眼

const MINUTE = 60 * 1000;

test("sleep stage thresholds are exact", () => {
  const at = (idleMs) => sleepStageFor(idleMs, {});
  assert.equal(at(0), "awake");
  assert.equal(at(45 * 1000), "awake");
  assert.equal(at(DROWSY_AFTER_MS - 1), "awake");
  assert.equal(at(DROWSY_AFTER_MS), "drowsy");
  assert.equal(at(ASLEEP_AFTER_MS - 1), "drowsy");
  assert.equal(at(ASLEEP_AFTER_MS), "asleep");
  assert.equal(at(60 * MINUTE), "asleep");
  assert.equal(DROWSY_AFTER_MS, 3 * MINUTE, "打瞌睡应该在第 3 分钟");
  assert.equal(ASLEEP_AFTER_MS, 6 * MINUTE, "睡着应该在第 6 分钟");
  assert.deepEqual(SLEEP_STAGES, ["awake", "drowsy", "asleep"]);
});

test("busy, disabled and nonsense idle times all mean awake", () => {
  for (const idleMs of [ASLEEP_AFTER_MS * 10, DROWSY_AFTER_MS, 0]) {
    assert.equal(sleepStageFor(idleMs, { busy: true }), "awake", "busy 时不该犯困");
  }
  assert.equal(sleepStageFor(ASLEEP_AFTER_MS * 10, { enabled: false }), "awake", "关掉就该醒着");
  for (const bad of [NaN, Infinity, -1, -1e9, undefined, null, "600000", {}]) {
    assert.equal(sleepStageFor(bad, {}), "awake", String(bad) + " 不该被判成困");
  }
});

test("sleep target weights", () => {
  assert.equal(sleepTarget("awake"), 0);
  assert.equal(sleepTarget("drowsy"), 0.55);
  assert.equal(sleepTarget("asleep"), 1);
  // 认不出的状态按醒着处理（宁可醒着，不要莫名其妙闭眼）
  assert.equal(sleepTarget("nope"), 0);
});

test("approachBlend never overshoots and never moves without time", () => {
  let v = 0;
  let previous = v;
  for (let i = 0; i < 600; i++) {
    v = approachBlend(v, 1, 1 / 60, 0.5);
    assert.ok(v >= previous - 1e-12, "必须单调靠近目标");
    assert.ok(v <= 1 + 1e-12, "不能冲过目标：" + v);
    previous = v;
  }
  assert.ok(v > 0.999, "1 秒后应该基本到位，实际 " + v);
  assert.equal(approachBlend(0.4, 1, 0, 0.5), 0.4, "dt=0 不该动");
  assert.equal(approachBlend(0.4, 1, -1, 0.5), 0.4, "dt<0 不该动");
  // 坏输入不能变成 NaN 传下去
  assert.equal(approachBlend(NaN, 1, 1 / 60), approachBlend(0, 1, 1 / 60));
  assert.equal(approachBlend(0.5, NaN, 1 / 60), approachBlend(0.5, 0, 1 / 60));
});

test("falling asleep is slower than waking up", () => {
  assert.ok(FALL_TAU_SECONDS > WAKE_TAU_SECONDS, "困下去应该比醒来慢");
  // 一帧 16ms 里，往下（往睡着）走的量要远小于往上（往醒）走的量
  const falling = stepSleep({ blend: 0 }, { idleMs: ASLEEP_AFTER_MS, dt: 1 / 60 }).blend;
  const waking = 1 - stepSleep({ blend: 1 }, { idleMs: 0, dt: 1 / 60 }).blend;
  assert.ok(falling < 0.01, "一帧就往睡着冲了 " + falling.toFixed(4) + "，太突然");
  assert.ok(falling < waking * 0.3, "困下去应该比醒来慢得多：" + falling + " vs " + waking);
  assert.ok(waking > 0.02, "一帧几乎不醒太迟钝：" + waking);
  // 半秒这个量级上"已经醒了一半"——这是体感目标，不是随口写的
  const halfSecond = 1 - stepSleep({ blend: 1 }, { idleMs: 0, dt: 0.5, busy: true }).blend;
  assert.ok(halfSecond > 0.5, "半秒后应该醒了一半以上，实际 " + halfSecond.toFixed(2));
});

test("eye close is driven by the blend, so waking is a gradual opening", () => {
  assert.equal(eyeCloseAmount(0), 0);
  assert.equal(eyeCloseAmount(0.1), 0, "0.2 以下完全不闭");
  assert.equal(eyeCloseAmount(0.2), 0);
  assert.equal(eyeCloseAmount(1), 1);
  assert.ok(eyeCloseAmount(-3) === 0 && eyeCloseAmount(9) === 1, "越界要夹住");
  assert.equal(eyeCloseAmount(NaN), 0);

  let previous = -1;
  for (let i = 0; i <= 100; i++) {
    const v = eyeCloseAmount(i / 100);
    assert.ok(v >= previous - 1e-12, "必须单调：blend 越大越闭");
    assert.ok(v >= 0 && v <= 1);
    previous = v;
  }
  // 犯困（0.55）时是半阖，不是全闭
  const drowsy = eyeCloseAmount(sleepTarget("drowsy"));
  assert.ok(drowsy > 0.3 && drowsy < 0.6, "犯困时眼皮应该半阖，实际 " + drowsy);
});

test("a 7 minute nap ends asleep with eyes shut", () => {
  const fps = 60;
  const dt = 1 / fps;
  let state = { stage: "awake", blend: 0 };
  const stages = [];
  const blends = [];
  for (let i = 0; i < 7 * 60 * fps; i++) {
    const idleMs = (i / fps) * 1000;
    const next = stepSleep(state, { idleMs, dt });
    // 状态只会按 awake → drowsy → asleep 走
    if (next.stage !== state.stage) stages.push(next.stage);
    state = { stage: next.stage, blend: next.blend };
    blends.push(next.blend);
  }
  assert.deepEqual(stages, ["drowsy", "asleep"], "应该先困再睡着");
  assert.ok(state.blend > 0.99, "7 分钟后应该睡熟，实际 " + state.blend);
  assert.ok(eyeCloseAmount(state.blend) > 0.99, "睡着时眼睛应该闭上");
  // 整个过程中权重不能跳
  let maxStep = 0;
  for (let i = 1; i < blends.length; i++) maxStep = Math.max(maxStep, Math.abs(blends[i] - blends[i - 1]));
  assert.ok(maxStep < 0.01, "单帧权重变化 " + maxStep.toFixed(5) + " 太大");
});

test("a tap wakes the pet quickly, and the eyes open gradually", () => {
  const dt = 1 / 60;
  let state = { stage: "asleep", blend: 1 };
  const trace = [];
  for (let i = 0; i < 4 * 60; i++) {
    const next = stepSleep(state, { idleMs: 0, dt, busy: true });
    state = { stage: next.stage, blend: next.blend };
    trace.push({ second: (i + 1) / 60, blend: next.blend, eyes: next.eyesShut });
  }
  assert.equal(state.stage, "awake");
  const at = (s) => trace[Math.min(trace.length - 1, Math.round(s * 60) - 1)];
  assert.ok(at(0.5).blend < 0.5, "半秒后应该醒过来一半以上，实际 " + at(0.5).blend);
  assert.ok(at(2).blend < 0.05, "两秒后应该基本清醒，实际 " + at(2).blend);
  assert.equal(at(4).blend, 0, "四秒后必须精确归零");
  // 眼睛是跟着权重慢慢睁开的：0.25 秒时还没全睁开
  assert.ok(at(0.25).eyes > 0.2, "被叫醒的瞬间眼睛不该直接全睁");
  assert.ok(at(1).eyes < 0.3, "1 秒后应该快睁开了，实际 " + at(1).eyes);
  let maxStep = 0;
  for (let i = 1; i < trace.length; i++) maxStep = Math.max(maxStep, Math.abs(trace[i].eyes - trace[i - 1].eyes));
  assert.ok(maxStep < 0.06, "眼皮单帧变化 " + maxStep.toFixed(4) + " 太大，会像抽一下");
});

test("hovering or doing something during a nap keeps the pet awake", () => {
  let state = { stage: "asleep", blend: 1 };
  for (let i = 0; i < 240; i++) {
    // 被摸 / 正在播动作 → busy，idleMs 再大也不该困
    const next = stepSleep(state, { idleMs: 30 * MINUTE, busy: true, dt: 1 / 60 });
    state = { stage: next.stage, blend: next.blend };
  }
  assert.equal(state.stage, "awake");
  assert.ok(state.blend < 0.01, "busy 时应该醒着");
});

// ---------------------------------------------------------------------------
// 姿态曲线：待机呼吸 + 睡意按 blend 插值
// ---------------------------------------------------------------------------

test("rest motion is exactly the idle harness at blend 0 and the nap pose at blend 1", () => {
  for (const t of [0, 0.37, 1, 2.5, 12.75]) {
    const idle = sampleRestMotion(t, 0);
    const base = sampleIdleMotion(t);
    for (const [key, value] of Object.entries(base)) {
      assert.ok(Math.abs((idle[key] || 0) - value) < 1e-12, "blend=0 时 " + key + " 应该等于待机");
    }
    const full = sampleRestMotion(t, 1);
    const nap = sampleSleepMotion(t);
    for (const [key, value] of Object.entries(nap)) {
      assert.ok(Math.abs((full[key] || 0) - value) < 1e-12, "blend=1 时 " + key + " 应该等于睡觉姿态");
    }
  }
  // 越界的 blend 要夹住，不能把姿态推到两条曲线之外
  assert.deepEqual(sampleRestMotion(1.5, -2), sampleRestMotion(1.5, 0));
  assert.deepEqual(sampleRestMotion(1.5, 7), sampleRestMotion(1.5, 1));
});

test("rest motion is continuous in both time and blend", () => {
  // 时间方向：60fps 下一帧一帧看
  for (const blend of [0, 0.3, 0.55, 1]) {
    let previous = sampleRestMotion(0, blend);
    let maxStep = 0;
    for (let i = 1; i <= 600; i++) {
      const current = sampleRestMotion(i / 60, blend);
      for (const key of Object.keys(current)) {
        maxStep = Math.max(maxStep, Math.abs((current[key] || 0) - (previous[key] || 0)));
      }
      previous = current;
    }
    assert.ok(maxStep < 0.01, "blend=" + blend + " 时每秒帧差 " + maxStep.toFixed(4) + " 太大");
  }
  // blend 方向：困下去/醒过来的过渡本身也不能有台阶
  let previous = sampleRestMotion(3, 0);
  let maxStep = 0;
  for (let i = 1; i <= 200; i++) {
    const current = sampleRestMotion(3, i / 200);
    for (const key of Object.keys(current)) {
      maxStep = Math.max(maxStep, Math.abs((current[key] || 0) - (previous[key] || 0)));
    }
    previous = current;
  }
  assert.ok(maxStep < 0.01, "blend 过渡的单步变化 " + maxStep.toFixed(4) + " 太大");
});

test("nap pose stays small enough to leave on all night", () => {
  let maxAbs = 0;
  let who = "";
  for (let i = 0; i <= 1200; i++) {
    const motion = sampleSleepMotion(i / 40);
    for (const [key, value] of Object.entries(motion)) {
      if (typeof value !== "number") continue;
      if (Math.abs(value) > maxAbs) {
        maxAbs = Math.abs(value);
        who = key;
      }
    }
  }
  // 头最多低 0.24、呼吸 0.027、重心 0.05 —— 都在"安静地睡着"的量级里
  assert.ok(maxAbs < 0.25, "睡觉姿态的 " + who + " 到了 " + maxAbs.toFixed(3) + "，太大了");
});

test("the nap pose actually droops the head and slows the breath", () => {
  // 待机呼吸是 1.72 rad/s，睡着是 0.58 rad/s
  const rate = (sample) => {
    let crossings = 0;
    let previous = sample(0);
    for (let i = 1; i <= 2000; i++) {
      const current = sample(i * 0.01);
      if (previous !== 0 && Math.sign(current) !== Math.sign(previous)) crossings++;
      previous = current;
    }
    return crossings / 20; // 20 秒里的零点数
  };
  const idleRate = rate((t) => sampleIdleMotion(t).breath);
  const napRate = rate((t) => sampleSleepMotion(t).breath);
  assert.ok(napRate < idleRate * 0.5, "睡着时呼吸该慢下来：" + napRate + " vs " + idleRate);

  let minHead = Infinity;
  let maxHead = -Infinity;
  for (let i = 0; i <= 400; i++) {
    const h = sampleSleepMotion(i * 0.1).headX;
    minHead = Math.min(minHead, h);
    maxHead = Math.max(maxHead, h);
  }
  assert.ok(minHead > 0.05, "睡着时头要一直低着（不是回正）：最低 " + minHead.toFixed(3));
  assert.ok(maxHead > minHead + 0.05, "还要有点打盹的起伏，不能是一个固定姿势");
});
