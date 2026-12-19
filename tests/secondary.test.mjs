import test from "node:test";
import assert from "node:assert/strict";
import {
  angularVelocity,
  collectHairBones,
  isHairBone,
  quatFromAxisAngle,
  quatMultiply,
  springParams,
  springStep,
} from "../renderer/secondary.mjs";

const Q = (x, y, z, w) => ({ x, y, z, w });
const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test("quaternion identity is neutral", () => {
  const q = Q(0.1, 0.2, 0.3, 0.9);
  const r = quatMultiply(q, Q(0, 0, 0, 1));
  assert.ok(close(r.x, q.x) && close(r.y, q.y) && close(r.z, q.z) && close(r.w, q.w));
});

test("angular velocity of a quarter turn about Y is pi over dt", () => {
  const prev = Q(0, 0, 0, 1);
  const now = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI / 2);
  const w = angularVelocity(prev, now, 0.5);
  assert.ok(close(w.y, Math.PI / 2 / 0.5, 1e-6));
  assert.ok(close(w.x, 0, 1e-9) && close(w.z, 0, 1e-9));
});

test("spring settles on its target without exploding", () => {
  const s = { value: 0, velocity: 0 };
  for (let i = 0; i < 240; i++) springStep(s, 0.3, 1 / 60, 120, 8.5);
  assert.ok(Math.abs(s.value - 0.3) < 1e-3, "settled at " + s.value);
  assert.ok(Number.isFinite(s.value) && Number.isFinite(s.velocity));
});

test("big time steps stay bounded", () => {
  const s = { value: 0, velocity: 0 };
  for (let i = 0; i < 200; i++) springStep(s, 0.4, 0.05, 120, 8.5);
  assert.ok(Math.abs(s.value) < 1, "value " + s.value);
  assert.ok(Number.isFinite(s.velocity));
});

test("hair bones are recognised and roots are skipped", () => {
  assert.equal(isHairBone("Hair_1_14").depth, 1);
  assert.equal(isHairBone("M-HairA_3_3").depth, 3);
  assert.equal(isHairBone("Hair_0_14#"), null, "root bone with # must be ignored");
  assert.equal(isHairBone("頭"), null);
  const picked = collectHairBones(["頭", "Hair_0_14#", "Hair_1_14", "HairD_2_5"]);
  assert.deepEqual(picked.map((p) => p.name), ["Hair_1_14", "HairD_2_5"]);
});

test("deeper segments are softer and swing further", () => {
  const a = springParams(1);
  const b = springParams(4);
  assert.ok(b.stiffness < a.stiffness);
  assert.ok(b.maxAngle > a.maxAngle);
  assert.ok(b.lagGain > a.lagGain);
});
