import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { actionById, GESTURE_REST, gestureMotion } from "../renderer/actions.mjs";
import { ARM_IK, gestureTargets } from "../renderer/arm-ik.mjs";
import { applyMotionPose, previewElapsed, sampleActionPose } from "../renderer/pose.mjs";

const action = actionById("singleHeart");
const at = phase => gestureMotion(action.gesture, phase);

test("单手比心先合指再歪头眨眼，补一个轻弹后平滑放回", () => {
  for (const p of [0, 1]) assert.deepEqual(at(p), GESTURE_REST);
  assert.ok(at(.25).indexR < -.45);
  const peak = at(action.phase);
  assert.equal(peak.indexR, 0);
  assert.equal(peak.wink, 1);
  assert.ok(peak.headZ < -.15);
  assert.ok(peak.targetZOffset > at(.65).targetZOffset);
  assert.ok(at(.65).targetZOffset > at(.56).targetZOffset);
  for (let i = 0; i <= 200; i++) {
    const p = i / 200;
    const motion = at(p);
    assert.ok(Object.values(motion).every(Number.isFinite));
    if (p < .36 || p > .57) assert.equal(motion.wink || 0, 0);
    const { R, L } = gestureTargets(action.gesture, motion);
    assert.equal(L, null);
    const arm = ARM_IK.R;
    assert.ok(R.distanceTo(arm.shoulder) < arm.upperLen + arm.foreLen);
  }
});

test("1883 正面比心时右手食指与拇指投影交叉，指尖在深度上分开", () => {
  const bytes = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const data = new Parser().parsePmx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(data, "");
  const pos = name => mesh.skeleton.getBoneByName("右" + name).getWorldPosition(new Vector3());
  for (const p of [.4, action.phase, .65, .7]) {
    const pose = sampleActionPose(action, previewElapsed(action, p), .6);
    applyMotionPose(mesh, pose);
    const index = pos("人指先");
    const thumb = pos("親指先");
    // 食指在拇指前方穿过，两根指尖都高出握拢的其他三根手指。
    assert.ok(pos("人指２").x < pos("親指１").x);
    assert.ok(index.x - thumb.x > .2 && index.z - thumb.z > .15);
    assert.ok(Math.abs(index.y - thumb.y) < .1);
    for (const name of ["中指３", "薬指３", "小指３"]) {
      assert.ok(Math.min(index.y, thumb.y) - pos(name).y > .15);
    }
  }
});
