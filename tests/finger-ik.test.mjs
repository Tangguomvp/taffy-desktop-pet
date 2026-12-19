import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { applyPinch, fingerFK, pinchTarget, solveFingerIK } from "../renderer/arm-ik.mjs";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

// 一条朝 +Y 伸直的三节手指。axis 决定它往哪个平面里弯：
// 绕 +X 正转会把指尖甩向 +Z（右手定则：X × Y = Z）。
function makeFinger({ lengths = [0.5, 0.3, 0.2], base = V(0, 0.3, 0), axis = V(1, 0, 0) } = {}) {
  const joints = lengths.map((length) => ({
    axis: axis.clone().normalize(),
    dir: V(0, 1, 0),
    length,
    bone: { quaternion: new THREE.Quaternion() },
  }));
  joints.base = base.clone();
  return joints;
}

// 一对"能互相靠近"的指头：食指绕 +Z 弯（指尖往 -X），拇指绕 -Z 弯（指尖往 +X）。
// 轴平行的两根手指永远收不拢（它们只能在同一平面里动），所以这里必须给不同的轴。
function makePinchRig() {
  return {
    index: makeFinger({ base: V(0.25, 0.55, 0), axis: V(0, 0, 1) }),
    thumb: makeFinger({ base: V(-0.25, 0.3, 0.1), axis: V(0, 0, -1) }),
  };
}

const total = (joints) => joints.reduce((n, j) => n + j.length, 0);
const restTip = (joints) => fingerFK(joints, joints.map(() => 0)).tip;
const restGap = (fingers) => restTip(fingers.index).distanceTo(restTip(fingers.thumb));

test("forward kinematics starts at the finger base, not the wrist", () => {
  const joints = makeFinger();
  const { tip, pivots } = fingerFK(joints, [0, 0, 0]);
  // 基座在 y=0.3，三节共 1.0，所以指尖在 y=1.3
  assert.ok(close(pivots[0].y, 0.3));
  assert.ok(close(tip.y, 1.3, 1e-9), "tip at " + tip.y);
  assert.ok(close(tip.x, 0) && close(tip.z, 0));
});

test("a curled chain folds sideways and never stretches", () => {
  const joints = makeFinger();
  const straight = fingerFK(joints, [0, 0, 0]).tip;
  const curled = fingerFK(joints, [0.8, 1.0, 0.6]).tip;
  assert.ok(curled.z > 0.1, "should fold toward +Z, got z=" + curled.z.toFixed(3));
  assert.ok(curled.length() <= straight.length() + 1e-9, "chain must not stretch");
});

test("IK reaches a reachable fingertip target", () => {
  const joints = makeFinger();
  const target = V(0, 0.3 + 0.9, 0.45);
  const solved = solveFingerIK(joints, target);
  assert.ok(solved.error < 0.05, "error " + solved.error.toFixed(4));
  assert.ok(solved.tip.distanceTo(target) < 0.05);
});

test("IK stays finite and bounded for an unreachable target", () => {
  const joints = makeFinger();
  const solved = solveFingerIK(joints, V(0, 5, 0));
  assert.ok(Number.isFinite(solved.error));
  assert.ok(solved.error > 1, "should report a real miss");
  for (const a of solved.angles) {
    assert.ok(Number.isFinite(a) && Math.abs(a) <= 2.9 + 1e-9, "angle out of range: " + a);
  }
});

test("IK never exceeds the per-joint angle limit", () => {
  const joints = makeFinger();
  const solved = solveFingerIK(joints, V(0, 0.1, 0.1), { maxAngle: 0.4 });
  for (const a of solved.angles) assert.ok(Math.abs(a) <= 0.4 + 1e-9, "angle " + a);
});

test("pinch target sits inside the reach of both fingers", () => {
  const fingers = makePinchRig();
  const target = pinchTarget(fingers);
  assert.ok(target, "should find a point");
  const reach = Math.min(
    fingers.index.base.length() + total(fingers.index),
    fingers.thumb.base.length() + total(fingers.thumb)
  );
  assert.ok(target.length() <= reach, "target " + target.length() + " beyond reach " + reach);
});

test("pinch pulls the two fingertips much closer together", () => {
  const fingers = makePinchRig();
  const before = restGap(fingers);
  const res = applyPinch(fingers, 1);
  assert.ok(res, "applyPinch should solve");
  assert.ok(res.gap < before * 0.35, "gap " + res.gap.toFixed(3) + " vs rest " + before.toFixed(3));
});

test("pinch at partial weight only partly closes (so it can fade)", () => {
  const fingers = makePinchRig();
  const before = restGap(fingers);
  const full = applyPinch(fingers, 1).gap;
  const half = applyPinch(fingers, 0.5).gap;
  assert.ok(half > full, "half weight must be less closed");
  assert.ok(half < before, "half weight must still move toward closed");
});

test("pinch writes the solved angles onto the bones", () => {
  const fingers = makePinchRig();
  applyPinch(fingers, 1);
  for (const key of ["index", "thumb"]) {
    // 不是每一节都必须弯（远端关节可能保持 0），但整根手指至少要有一节转了
    let moved = false;
    for (const joint of fingers[key]) {
      const q = joint.bone.quaternion;
      assert.ok(Number.isFinite(q.x) && Number.isFinite(q.w), key + " bone got a non-finite quaternion");
      assert.ok(Math.abs(q.length() - 1) < 1e-9, key + " bone is not a unit quaternion");
      if (Math.abs(q.w) < 0.9999) moved = true;
    }
    assert.ok(moved, key + " 一节都没动");
  }
});

test("a missing finger makes pinch a no-op instead of throwing", () => {
  assert.equal(applyPinch({ index: makeFinger() }, 1), null);
  assert.equal(applyPinch(null, 1), null);
  assert.equal(pinchTarget({}), null);
});
