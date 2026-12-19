import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { blendArmStages, handFrame, solveWrist } from "../renderer/arm-ik.mjs";

const pose = (x, y, z) => ({ x, y, z });
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const same = (a, b, tol = 1e-6) =>
  close(a.x, b.x, tol) && close(a.y, b.y, tol) && close(a.z, b.z, tol);

const stage = (weight, upperR, elbowR) => ({
  weight,
  solved: { R: { upper: upperR, elbow: elbowR || upperR }, L: null },
});

const base = pose(0.1, 0.2, 0.3);

// ---------------------------------------------------------------------------
// blendArmStages（手臂方案混合）
// ---------------------------------------------------------------------------

test("no stages returns the base pose untouched", () => {
  const out = blendArmStages(base, [], "R", "upper");
  assert.deepEqual(out, base);
  assert.notEqual(out, base, "should return a copy, not the caller's object");
});

test("a full-weight stage replaces the base pose", () => {
  const target = pose(-1, 2, 3);
  assert.ok(same(blendArmStages(base, [stage(1, target)], "R", "upper"), target));
});

test("a half-weight stage lands halfway", () => {
  const out = blendArmStages(base, [stage(0.5, pose(1, 0, 0))], "R", "upper");
  assert.ok(close(out.x, (0.1 + 1) / 2));
  assert.ok(close(out.y, 0.1));
  assert.ok(close(out.z, 0.15));
});

test("stages compose in order, later ones override earlier ones", () => {
  const out = blendArmStages(base, [stage(0.5, pose(2, 2, 2)), stage(0.5, pose(4, 4, 4))], "R", "upper");
  for (const [got, want] of [[out.x, (1.05 + 4) / 2], [out.y, (1.1 + 4) / 2], [out.z, (1.15 + 4) / 2]]) {
    assert.ok(close(got, want));
  }
});

test("upper and elbow come from the same stage but different channels", () => {
  const s = stage(1, pose(1, 1, 1), pose(9, 9, 9));
  assert.ok(same(blendArmStages(base, [s], "R", "upper"), pose(1, 1, 1)));
  assert.ok(same(blendArmStages(base, [s], "R", "elbow"), pose(9, 9, 9)));
});

test("a stage that only solved the left side is skipped on the right", () => {
  assert.deepEqual(blendArmStages(base, [stage(1, pose(5, 5, 5))], "L", "upper"), base);
});

test("zero, negative and NaN weights are inert", () => {
  for (const w of [0, -1, NaN]) {
    assert.deepEqual(blendArmStages(base, [stage(w, pose(5, 5, 5))], "R", "upper"), base);
  }
});

test("weights above one are clamped instead of overshooting", () => {
  assert.ok(same(blendArmStages(base, [stage(3, pose(-1, 2, 3))], "R", "upper"), pose(-1, 2, 3)));
});

// 这一条是整个淡出机制正确性的核心：打断那一帧，新动作权重是 0、残影权重是 1，
// 合成结果必须**精确等于残影**（也就是打断前最后一帧画出来的姿态），否则接缝会跳。
test("a residual at full weight reproduces the last drawn pose exactly", () => {
  const lastDrawn = pose(-0.42, 0.83, 1.04);
  const stages = [
    { weight: 0, solved: { R: { upper: pose(5, 5, 5), elbow: pose(5, 5, 5) }, L: null } },
    { weight: 1, solved: { R: { upper: lastDrawn, elbow: lastDrawn }, L: null } },
  ];
  assert.deepEqual(blendArmStages(base, stages, "R", "upper"), lastDrawn);
});

// ---------------------------------------------------------------------------
// handFrame（手部静止基准）
// ---------------------------------------------------------------------------

// 右手：手指朝 -Z，拇指朝 -X（手臂前伸、掌心朝下）→ 掌心法线应朝 -Y
test("right hand: thumb crossed with fingers gives the palm normal", () => {
  const f = handFrame(v(0, 0, 0), v(0, 0, -1), v(-1, 0, 0), "R");
  assert.ok(same(f.fwd, v(0, 0, -1)));
  assert.ok(same(f.palm, v(0, -1, 0)), "palm should face down, got " + f.palm.toArray());
});

// 左手是 X 镜像：拇指换到 +X，掌心法线仍是镜像后的 (0,-1,0)。
// 叉乘在镜像变换下反号，所以左手必须乘 -1——这条测试就是为了钉住这个符号。
test("left hand mirrors the right instead of flipping the palm", () => {
  const f = handFrame(v(0, 0, 0), v(0, 0, -1), v(1, 0, 0), "L");
  assert.ok(same(f.fwd, v(0, 0, -1)));
  assert.ok(same(f.palm, v(0, -1, 0)), "left palm should mirror, got " + f.palm.toArray());
});

test("a degenerate hand (thumb collinear with fingers) has no frame", () => {
  assert.equal(handFrame(v(0, 0, 0), v(0, 0, -1), v(0, 0, -2), "R"), null);
  assert.equal(handFrame(v(0, 0, 0), v(0, 0, 0), v(-1, 0, 0), "R"), null);
});

// ---------------------------------------------------------------------------
// solveWrist（腕部朝向）
// ---------------------------------------------------------------------------

const REST = handFrame(v(0, 0, 0), v(0, 0, -1), v(-1, 0, 0), "R"); // fwd=-Z, palm=-Y

// 世界旋转 = parent * local，必须把静止基准搬到目标基准上
function assertAimsAt(local, parent, rest, aim) {
  const world = (parent ? parent.clone() : new THREE.Quaternion()).multiply(local);
  const fwd = rest.fwd.clone().applyQuaternion(world);
  const palm = rest.palm.clone().applyQuaternion(world);
  const wantFwd = v(aim.finger.x, aim.finger.y, aim.finger.z).normalize();
  const wantPalm = v(aim.palm.x, aim.palm.y, aim.palm.z);
  wantPalm.sub(wantFwd.clone().multiplyScalar(wantPalm.dot(wantFwd))).normalize();
  assert.ok(same(fwd, wantFwd, 1e-6), "finger off: " + fwd.toArray());
  assert.ok(same(palm, wantPalm, 1e-6), "palm off: " + palm.toArray());
}

test("aiming at the rest frame is a no-op", () => {
  const local = solveWrist(REST, { finger: { x: 0, y: 0, z: -1 }, palm: { x: 0, y: -1, z: 0 } }, null);
  assert.ok(Math.abs(local.w) > 0.999, "expected identity, got " + local.w);
});

test("wrist rotation makes the palm face where the gesture asks", () => {
  const aim = { finger: { x: 1, y: 0, z: 0 }, palm: { x: 0, y: 0, z: 1 } };
  const local = solveWrist(REST, aim, null);
  assertAimsAt(local, null, REST, aim);
});

test("wrist rotation composes correctly under an arbitrary arm pose", () => {
  const aim = { finger: { x: 0, y: 1, z: 0 }, palm: { x: 1, y: 0, z: 0 } };
  const parent = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -1.1, 0.3, "XYZ"));
  // 只传掌心、不传手指：手指方向保持静止基准，父骨旋转照常生效
  const local = solveWrist(REST, aim, parent);
  assertAimsAt(local, parent, REST, aim);
});

test("omitting the finger direction keeps the resting one", () => {
  // 只给掌心（+Y，与静止手指 -Z 垂直）→ 应该只产生绕手指轴的 roll，手指方向不变
  const local = solveWrist(REST, { palm: { x: 0, y: 1, z: 0 } }, null);
  const world = new THREE.Quaternion().multiply(local);
  assert.ok(same(REST.fwd.clone().applyQuaternion(world), REST.fwd, 1e-6), "finger direction drifted");
  assert.ok(same(REST.palm.clone().applyQuaternion(world), v(0, 1, 0), 1e-6));
});

test("an impossible aim (palm parallel to fingers) is rejected", () => {
  assert.equal(solveWrist(REST, { finger: { x: 0, y: 0, z: -1 }, palm: { x: 0, y: 0, z: -1 } }, null), null);
  assert.equal(solveWrist(REST, null, null), null);
  assert.equal(solveWrist(null, { palm: { x: 0, y: 1, z: 0 } }, null), null);
});

test("wrist rotation never introduces a scale or a NaN", () => {
  const parent = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.1, 0.7, -1.9, "XYZ"));
  const local = solveWrist(REST, { finger: { x: 0.3, y: -1, z: 0.2 }, palm: { x: -1, y: 0, z: 0.3 } }, parent);
  for (const key of ["x", "y", "z", "w"]) assert.ok(Number.isFinite(local[key]), key);
  assert.ok(close(local.length(), 1, 1e-9), "not a unit quaternion");
});
