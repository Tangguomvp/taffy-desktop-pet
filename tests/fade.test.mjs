import test from "node:test";
import assert from "node:assert/strict";

import {
  FADE_SECONDS,
  addMotion,
  createActionFade,
  numericChannels,
  scaleMotion,
  smoothstep,
} from "../renderer/fade.mjs";
import { sampleDanceMotion, sampleWaveMotion } from "../renderer/motion.mjs";

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

// 按 60fps 推进，返回每个采样点的权重
function run(fade, slot, seconds = FADE_SECONDS, dt = 1 / 60) {
  const weights = [];
  const steps = Math.ceil(seconds / dt);
  for (let i = 0; i < steps; i++) {
    fade.tick(dt);
    const r = fade.get(slot);
    weights.push(r ? r.weight : 0);
  }
  return weights;
}

test("smoothstep is 0 at 0, 1 at 1, and flat at both ends", () => {
  assert.equal(smoothstep(0), 0);
  assert.equal(smoothstep(1), 1);
  assert.equal(smoothstep(0.5), 0.5);
  // 两端导数接近 0：接上和脱开都没有速度突变
  assert.ok(smoothstep(0.005) < 0.001);
  assert.ok(1 - smoothstep(0.995) < 0.001);
});

test("a freshly captured motion starts at full weight", () => {
  const fade = createActionFade();
  const m = sampleWaveMotion(0.5);
  assert.equal(fade.capture("gesture", m, { kind: "gesture", name: "wave" }), true);
  const r = fade.get("gesture");
  assert.equal(r.weight, 1);
  assert.equal(r.spec.name, "wave");
  // 冻结的必须是"打断那一帧的输出"本身
  for (const key of Object.keys(numericChannels(m))) {
    assert.ok(close(r.motion[key], m[key]), key + " changed on capture");
  }
  assert.ok(fade.active);
});

test("weight decays monotonically and the slot disappears when done", () => {
  const fade = createActionFade();
  fade.capture("gesture", sampleWaveMotion(0.5));
  const weights = run(fade, "gesture");
  assert.ok(weights.length > 5);
  for (let i = 1; i < weights.length; i++) {
    assert.ok(weights[i] <= weights[i - 1], "weight went up at step " + i);
  }
  assert.equal(weights[weights.length - 1], 0, "residual must be gone at the end");
  assert.equal(fade.get("gesture"), null);
  assert.equal(fade.active, false);
});

test("the fade takes about FADE_SECONDS, not one frame and not forever", () => {
  const fade = createActionFade();
  fade.capture("gesture", sampleWaveMotion(0.5));
  // 半程时还明显存在
  for (let i = 0; i < 5; i++) fade.tick(FADE_SECONDS / 10);
  const mid = fade.get("gesture");
  assert.ok(mid && mid.weight > 0.2 && mid.weight < 0.9, "mid weight " + (mid && mid.weight));
  // 走完就没了
  fade.tick(FADE_SECONDS);
  assert.equal(fade.get("gesture"), null);
});

test("a broken clock does not skip the whole fade", () => {
  const fade = createActionFade();
  fade.capture("gesture", sampleWaveMotion(0.5));
  fade.tick(0);
  fade.tick(-1);
  fade.tick(NaN);
  const r = fade.get("gesture");
  assert.ok(r, "residual must survive a bad dt");
  assert.equal(r.weight, 1);
});

test("scaleMotion multiplies every numeric channel without mutating the input", () => {
  const m = sampleDanceMotion(0.4);
  const before = { ...m };
  const scaled = scaleMotion(m, 0.25);
  for (const key of Object.keys(numericChannels(m))) {
    assert.ok(close(scaled[key], before[key] * 0.25, 1e-12), key);
    assert.equal(m[key], before[key], key + " was mutated");
  }
});

test("addMotion sums channels and treats a missing channel as zero", () => {
  const a = { headX: 0.2, headY: -0.1 };
  const b = { headY: 0.05, handW: 1 };
  const out = addMotion(a, b);
  assert.equal(out.headX, 0.2);
  assert.ok(close(out.headY, -0.05));
  assert.equal(out.handW, 1);
  // 入参不动
  assert.equal(a.headY, -0.1);
  assert.equal(b.headY, 0.05);
});

test("non-finite and non-numeric channels are dropped", () => {
  const out = numericChannels({ a: 1, b: NaN, c: Infinity, d: "x", e: null, f: { g: 1 }, h: 2 });
  assert.deepEqual(Object.keys(out).sort(), ["a", "h"]);
});

test("capturing something without numeric channels clears the slot instead of holding garbage", () => {
  const fade = createActionFade();
  fade.capture("body", sampleDanceMotion(0.4));
  assert.equal(fade.capture("body", null), false);
  assert.equal(fade.get("body"), null);
  assert.equal(fade.capture("body", {}), false);
  assert.equal(fade.active, false);
});

test("slots fade independently and can be captured again while fading", () => {
  const fade = createActionFade();
  fade.capture("gesture", sampleWaveMotion(0.5));
  for (let i = 0; i < 3; i++) fade.tick(1 / 60);
  const before = fade.get("gesture").weight;
  assert.ok(before < 1);

  fade.capture("body", sampleDanceMotion(0.4));
  // 重新 capture 同一个 slot = 从当前这一代重新开始（打断再打断）
  fade.capture("gesture", sampleWaveMotion(0.7));
  assert.equal(fade.get("gesture").weight, 1);
  assert.equal(fade.get("body").weight, 1);
  assert.equal(fade.has("stomp"), false);
});

test("sum of a fading residual and a fresh action stays continuous at the seam", () => {
  // 模拟打断：旧动作停在 p=0.5，新动作从 p=0 开始
  const oldTail = sampleWaveMotion(0.5);
  const fresh = sampleWaveMotion(0);
  const fade = createActionFade();
  fade.capture("gesture", oldTail);

  const atSeam = addMotion(fresh, scaleMotion(fade.get("gesture").motion, fade.get("gesture").weight));
  for (const key of Object.keys(numericChannels(oldTail))) {
    assert.ok(close(atSeam[key], oldTail[key], 1e-12), key + " jumped at the seam");
  }
});

test("clear() drops every residual", () => {
  const fade = createActionFade();
  fade.capture("gesture", sampleWaveMotion(0.5));
  fade.capture("body", sampleDanceMotion(0.4));
  assert.equal(fade.active, true);
  fade.clear();
  assert.equal(fade.active, false);
  assert.equal(fade.get("gesture"), null);
});
