import test from "node:test";
import assert from "node:assert/strict";

import {
  ACTIONS,
  GESTURES,
  IDLE_MOTIONS,
  IDLE_MOTION_IDS,
  idleMotion,
  idleMotionDuration,
  gestureMotion,
} from "../renderer/actions.mjs";
import { BODY_REST } from "../renderer/actions.mjs";

// 待机微动作有两种：自带加性曲线（sampler），或者委托给手势系统（gesture，要手部 IK）。
// 后者没有 sampler，但同样要满足"首尾归零 / 连续 / 幅度可控"，所以统一到用例列表里。
const CASES = IDLE_MOTION_IDS.map((id) => {
  const spec = IDLE_MOTIONS[id];
  if (spec.sampler) return { id, sample: (p) => spec.sampler(p), viaGesture: false };
  if (spec.gesture) return { id, sample: (p) => gestureMotion(spec.gesture, p), viaGesture: true };
  return { id, sample: () => null, viaGesture: false };
});

// 待机微动作是"空闲时随机叠上去"的，所以它必须：
//   1. 首尾精确归零（否则会从待机里凭空跳出来）
//   2. 全程连续（不能一格一格跳）
//   3. 幅度小（它是一段安静的小动作，不是表演）
//   4. 不出现在菜单里

test("idle motion registry is populated and self-consistent", () => {
  assert.ok(IDLE_MOTION_IDS.length >= 2, "至少要有两个待机微动作");
  for (const id of IDLE_MOTION_IDS) {
    const spec = IDLE_MOTIONS[id];
    assert.ok(spec, id + " 没有定义");
    assert.ok(idleMotionDuration(id) > 0, id + " 没有时长");
    if (spec.sampler) {
      assert.equal(typeof spec.sampler, "function", id + " 的 sampler 不是函数");
    } else {
      // 委托给手势的：手势必须真的注册过，否则调度时会静默不播
      assert.ok(spec.gesture, id + " 既没有 sampler 也没有 gesture");
      assert.ok(GESTURES[spec.gesture], id + " 引用了不存在的手势 " + spec.gesture);
    }
  }
});

test("idle motions stay out of the action menu", () => {
  const menu = new Set(ACTIONS.map((spec) => spec.id));
  for (const id of IDLE_MOTION_IDS) {
    assert.ok(!menu.has(id), id + " 不应该出现在动作菜单里");
  }
});

for (const { id, sample, viaGesture } of CASES) {
  test(id + " starts and ends exactly at rest", () => {
    for (const p of [0, 1]) {
      const motion = sample(p);
      for (const [key, value] of Object.entries(BODY_REST)) {
        assert.ok(
          Math.abs((motion[key] || 0) - value) < 1e-9,
          id + " 在 p=" + p + " 的 " + key + " 不是静息值：" + motion[key]
        );
      }
    }
    // 边界之外也不能有残留
    assert.deepEqual(sample(-0.5), sample(0));
    assert.deepEqual(sample(1.5), sample(0));
  });

  test(id + " is continuous over its whole span", () => {
    const steps = 200;
    let previous = sample(0);
    let maxDelta = 0;
    for (let i = 1; i <= steps; i++) {
      const current = sample(i / steps);
      for (const key of Object.keys(BODY_REST)) {
        maxDelta = Math.max(maxDelta, Math.abs((current[key] || 0) - (previous[key] || 0)));
      }
      previous = current;
    }
    // 200 采样点下相邻帧差超过 0.02 就说明有台阶
    assert.ok(maxDelta < 0.02, id + " 的最大单步变化 " + maxDelta.toFixed(4) + " 太大");
  });

  test(id + " keeps its amplitude small", () => {
    let maxAbs = 0;
    let who = "";
    for (let i = 0; i <= 100; i++) {
      const motion = sample(i / 100);
      for (const [key, value] of Object.entries(motion)) {
        if (typeof value !== "number") continue;
        // weight 是混合权重（0..1），不是姿态通道，不该按幅度判
        if (key === "weight") continue;
        if (Math.abs(value) > maxAbs) {
          maxAbs = Math.abs(value);
          who = key;
        }
      }
    }
    // 纯加性曲线的通道都在 0.25 以内（弧度 / 模型单位）。
    // 委托给手势的那些走的是 IK 目标偏移，量纲不同，上限放宽到 0.6。
    const limit = viaGesture ? 0.6 : 0.25;
    assert.ok(maxAbs < limit, id + " 的 " + who + " 到了 " + maxAbs.toFixed(3) + "，太大了");
  });
}

test("an unknown idle motion is a safe no-op", () => {
  assert.equal(idleMotion("nope", 0.5), null);
  assert.equal(idleMotionDuration("nope"), 0);
});
