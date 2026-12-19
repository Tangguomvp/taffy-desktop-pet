import test from "node:test";
import assert from "node:assert/strict";
import {
  actionById, gestureDuration, gestureMotion, GESTURES,
} from "../renderer/actions.mjs";
import { ARM_IK, gestureShape, gestureTargets, resolveGesture } from "../renderer/arm-ik.mjs";
import {
  getLegRig, plantedCenterY, sampleBowMotion, sampleDanceMotion, sampleNodMotion,
  sampleShakeMotion, sampleSpinMotion, sampleStompMotion, sampleWalkMotion,
  sampleWaveMotion, setLegRig, WALK_STEP_RATE,
} from "../renderer/motion.mjs";

test("spin has no pose or velocity cut on either side of the windup and stop", () => {
  for (const p of [0.12, 0.8]) {
    const dt = 1e-5;
    const a = sampleSpinMotion(p - dt);
    const b = sampleSpinMotion(p);
    const c = sampleSpinMotion(p + dt);
    for (const channel of ["turns", "bodyX", "bodyZ", "armOpen"]) {
      const dv = (a[channel] + c[channel] - 2 * b[channel]) / dt;
      assert.ok(Math.abs(dv) < 0.01, `${channel} velocity cut at ${p}`);
    }
  }
});

test("the first nod carries the accent and the body follows the head", () => {
  const early = sampleNodMotion(0.1);
  const first = sampleNodMotion(0.3);
  const second = sampleNodMotion(0.65);
  assert.ok(early.headX < 0);
  assert.ok(first.headX > second.headX && second.headX > 0.15);
  assert.ok(sampleNodMotion(0.34).bodyX > first.bodyX);
  for (const p of [0.14, 0.32, 0.5, 0.68, 0.86]) {
    const dt = 1e-5;
    const dv = sampleNodMotion(p - dt).headX + sampleNodMotion(p + dt).headX - 2 * sampleNodMotion(p).headX;
    assert.ok(Math.abs(dv / dt) < 0.01);
  }
});

test("head shake loses amplitude before coming to rest", () => {
  const peak = (from, to) => Math.max(...Array.from(
    { length: to - from + 1 }, (_, i) => Math.abs(sampleShakeMotion((from + i) / 100).headY)
  ));
  assert.ok(peak(10, 45) > peak(65, 95) * 1.5);
});

test("wave holds the head tilt while the hand starts lowering", () => {
  const early = sampleWaveMotion(0.18);
  const late = sampleWaveMotion(0.87);
  assert.ok(early.weight > 0.6 && Math.abs(early.headZ) < 0.04);
  assert.ok(late.weight < 0.4 && Math.abs(late.headZ) > 0.04);
});

test("cheer lifts both curled paws, then accents each side in turn", () => {
  const spec = actionById("cheer");
  assert.equal(spec?.kind, "gesture");
  assert.equal(GESTURES[spec.gesture].arms, "both");
  assert.ok(gestureDuration(spec.gesture) > 0);
  assert.deepEqual(gestureShape(spec.gesture), { R: "fist", L: "fist" });
  const first = gestureMotion(spec.gesture, 0.4);
  const second = gestureMotion(spec.gesture, 0.62);
  assert.ok(first.targetYOffset - first.targetYOffsetL > 0.35);
  assert.ok(second.targetYOffsetL - second.targetYOffset > 0.35);
  assert.ok(first.headZ * second.headZ < 0);
  for (const p of [0, 1]) {
    for (const v of Object.values(gestureMotion(spec.gesture, p))) assert.equal(v, 0);
  }
});

test("wave and cheer keep both wrists clear of the hair without locking the elbows", () => {
  for (const name of ["wave", "cheer"]) {
    const previous = {};
    for (let i = 0; i <= 300; i++) {
      const pose = gestureMotion(name, i / 300);
      const targets = gestureTargets(name, pose);
      const solved = resolveGesture(name, pose);
      for (const side of name === "wave" ? ["R"] : ["R", "L"]) {
        const { shoulder, upperLen, foreLen } = ARM_IK[side];
        const wrist = targets[side];
        assert.ok(wrist.distanceTo(shoulder) < 0.94 * (upperLen + foreLen));
        // 在这个高度，|x| >= 1.7 的前发表面 z <= 1.48（tools/probe-surface.json）。
        assert.ok(Math.abs(wrist.x) > 1.7 && wrist.z > 2.1);
        if (previous[side]) {
          for (const joint of ["upper", "elbow"]) {
            for (const axis of ["x", "y", "z"]) {
              const delta = solved[side][joint][axis] - previous[side][joint][axis];
              assert.ok(Math.abs(delta) < 0.09, `${name} ${side} ${joint}.${axis} at ${i}`);
            }
          }
        }
        previous[side] = solved[side];
      }
    }
  }
});

test("ankle compensation keeps the walking shoe pitch independent of hip and knee", () => {
  for (const strength of [0, 0.4, 1]) {
    for (let i = 0; i <= 120; i++) {
      const walk = sampleWalkMotion((2 * i) / (120 * WALK_STEP_RATE), strength);
      for (const side of ["R", "L"]) {
        const pitch = walk["ankle" + side] - walk["leg" + side] - walk["knee" + side];
        assert.ok(Math.abs(pitch - walk["foot" + side]) < 1e-9);
      }
    }
  }
});

test("the supporting leg stays grounded throughout the dance", () => {
  for (let i = 0; i <= 300; i++) {
    const pose = sampleDanceMotion(i / 300);
    const planted = plantedCenterY(pose.legR, pose.kneeR, pose.legL, pose.kneeL);
    assert.ok(Math.abs(pose.centerY - planted) < 1e-9);
  }
});

test("hands take a mirrored arc around the skirt when entering and leaving the dance", () => {
  for (const p of [0.06, 0.93]) {
    const pose = sampleDanceMotion(p);
    assert.ok(pose.handDX < -0.4);
    assert.equal(pose.handDXL, -pose.handDX);
  }
  assert.ok(Math.abs(sampleDanceMotion(0.5).handDX) < 1e-9);
});

// 用 1883 的静息骨骼和鞋底采样点，在矢状面独立复算支撑高度。
// 大腿和小腿的 z 偏移为 +0.019、-0.236，鞋跟和鞋尖距脚踝 -0.66、+1.10。
function soleHeight(pose, side, walking) {
  const hip = pose["leg" + side];
  const shin = hip + pose["knee" + side];
  const pitch = (walking ? pose["ankle" + side] : -pose["foot" + side]) - shin;
  const ankleY = 0.97 + pose.centerY
    + 2.629 * (1 - Math.cos(hip)) + 0.019 * Math.sin(hip)
    + 2.771 * (1 - Math.cos(shin)) - 0.236 * Math.sin(shin);
  const toe = 1.1 * Math.sin(pitch);
  const heel = -0.66 * Math.sin(pitch);
  return ankleY - 0.967 * Math.cos(pitch) - Math.max(toe, heel);
}

test("the lower shoe stays on the floor as the foot rolls or the knees bend", (t) => {
  const { upper, lower } = getLegRig();
  t.after(() => setLegRig(upper, lower));
  setLegRig(2.629, 2.771);
  const motions = {
    walk: p => sampleWalkMotion(p * 2 / WALK_STEP_RATE),
    stomp: sampleStompMotion, dance: sampleDanceMotion, nod: sampleNodMotion, bow: sampleBowMotion,
  };
  for (const [name, sample] of Object.entries(motions)) {
    for (let i = 0; i <= 240; i++) {
      const pose = sample(i / 240);
      const floor = Math.min(...["R", "L"].map(side => soleHeight(pose, side, name === "walk")));
      assert.ok(Math.abs(floor) < 0.055, `${name} at ${i}/240 sole height ${floor}`);
    }
  }
});
