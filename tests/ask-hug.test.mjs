import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById, GESTURE_REST, gestureMotion } from "../renderer/actions.mjs";
import { ARM_IK, gestureTargets } from "../renderer/arm-ik.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

const action = actionById("askHug");
const sample = phase => gestureMotion(action.gesture, phase);

test("求抱抱先拢手再向前张开，食指先舒展，小指先回勾，眨眼只占邀请的一拍", () => {
  for (const p of [0, 1]) assert.deepEqual(sample(p), GESTURE_REST);
  const before = sample(.2), opening = sample(.335), open = sample(action.phase);
  const curl = sample(.604), draw = sample(.694);
  assert.ok(opening.indexR < opening.indexL && opening.indexR < opening.pinkyR);
  assert.ok(curl.pinkyR > curl.pinkyL && curl.pinkyR > curl.indexR + .4);
  assert.ok(open.headZ < -.13 && !open.wink && draw.wink > .95 && !sample(.8).wink);
  for (const s of ["R", "L"]) {
    const at = motion => gestureTargets(action.gesture, motion)[s];
    assert.ok(Math.abs(at(open).x) > Math.abs(at(before).x) + 1.9);
    assert.ok(at(open).z > at(before).z + .47);
    assert.ok(Math.abs(at(draw).x) < Math.abs(at(open).x) - .25 && at(draw).z > at(open).z);
    assert.ok(open["pinky" + s] < .03 && draw["pinky" + s] > .72);
  }
});

test("求抱抱的实际骨架保持屈肘、腕部舒展，张手时两掌朝内偏向前方", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(pmx, "");
  const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());
  const span = previewElapsed(action, 1), down = new Vector3(0, -1, 0);
  for (let i = 0; i <= 200; i++) {
    const p = i / 200, t = span * p;
    const pose = samplePreviewPose(mesh, action, t, t, span);
    const targets = gestureTargets(action.gesture, pose.gesture);
    applyMotionPose(mesh, pose);
    mesh.updateMatrixWorld(true);
    for (const [s, side, sign] of [["R", "右", 1], ["L", "左", -1]]) {
      const { shoulder, upperLen, foreLen } = ARM_IK[s];
      const arm = pos(side + "腕D"), elbow = pos(side + "ひじD"), wrist = pos(side + "手首");
      const hand = pos(side + "中指１").sub(wrist).normalize();
      const at = side + " @" + p;
      assert.ok(targets[s].distanceTo(shoulder) < .93 * (upperLen + foreLen), at + " 伸臂过直");
      assert.ok(elbow.clone().sub(arm).angleTo(down) < 1.45, at + " 抬肘过高");
      assert.ok(hand.angleTo(wrist.sub(elbow)) < .39, at + " 折腕");
      if (p >= .44 && p <= .55) {
        const palm = pos(side + "人指１").sub(pos(side + "小指１")).cross(hand).normalize().multiplyScalar(sign);
        assert.ok(palm.x * sign > .65 && palm.z > .32, at + " 掌心偏转");
      }
    }
  }
});
