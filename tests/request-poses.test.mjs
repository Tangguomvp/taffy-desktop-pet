import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Quaternion, Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { ACTIONS, GESTURE_REST, actionById, gestureControlsArms, gestureDuration, gestureMotion } from "../renderer/actions.mjs";
import { ARM_IK, gestureTargets } from "../renderer/arm-ik.mjs";
import { applyMotionPose, armStagesForPose, previewElapsed, sampleActionPose } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";
import { refineHandSurface } from "../renderer/hand-surface.mjs";

const requests = ["askPat", "askFish", "careJoy"];

test("撒娇与回应动作能由桌宠调度，单独保留在原有菜单之外", () => {
  for (const id of requests) {
    assert.ok(!ACTIONS.some(a => a.id === id));
    const action = actionById(id);
    assert.equal(action.kind, "gesture");
    assert.equal(action.gesture, id);
    assert.ok(gestureControlsArms(id));
    assert.ok(gestureDuration(id) > 0);
    assert.equal(gestureMotion(id, action.phase).weight, 1);
    for (const p of [0, 1]) assert.deepEqual(gestureMotion(id, p), GESTURE_REST);
  }
});

test("求摸头伸出食指轻点两次，讨鱼时先看手心再抬头，回应时展开双手眨一次眼", () => {
  const pat = p => gestureMotion("askPat", p);
  assert.ok(pat(.49).headZ < -.15 && pat(.49).indexR < .01);
  assert.ok(pat(.4).wristR > pat(.56).wristR && pat(.56).wristR > .12);
  assert.ok(pat(.55).bodyX > pat(.27).bodyX);
  const fish = p => gestureMotion("askFish", p);
  assert.ok(fish(.22).headX > .14 && fish(.44).headX < -.1);
  assert.ok(fish(.39).pinkyR > fish(.39).indexR);
  assert.ok(fish(.4).targetYOffset > fish(.52).targetYOffset + .3);
  assert.ok(fish(.64).targetYOffsetL > fish(.52).targetYOffsetL + .12);
  const joy = p => gestureMotion("careJoy", p);
  assert.ok(joy(.3).shoulderR > joy(.3).shoulderL && joy(.54).shoulderR < joy(.54).shoulderL);
  assert.ok(joy(.22).pinkyL > 1 && joy(.44).pinkyL < .01);
  assert.equal(joy(.44).wink, 1);
  assert.equal(joy(.33).wink, 0);
  assert.equal(joy(.56).wink, 0);
});

test("手腕留有屈肘余量，手掌与前臂的夹角不超过 45 度", () => {
  for (const id of requests) {
    const action = actionById(id);
    for (let i = 1; i < 240; i++) {
      const pose = sampleActionPose(action, previewElapsed(action, i / 240), 0);
      assert.ok(Object.values(pose.gesture).every(Number.isFinite));
      const [stage] = armStagesForPose(pose);
      if (!stage) continue;
      const targets = gestureTargets(id, pose.gesture);
      for (const s of ["R", "L"]) {
        const { shoulder, upperLen, foreLen } = ARM_IK[s];
        const aim = new Vector3().copy(stage.palm["finger" + s]).normalize();
        assert.ok(targets[s].distanceTo(shoulder) < .95 * (upperLen + foreLen), id);
        assert.ok(stage.solved[s].forearmDir.dot(aim) > Math.SQRT1_2, id);
      }
    }
  }
});

test("1883 实际骨架抬手和收手时不翻腕，蒙皮后的手指绕开裙边", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(pmx, "");
  const hands = refineHandSurface(mesh);
  const { position } = mesh.geometry.attributes;
  const v = new Vector3();
  const wrists = ["右手首", "左手首"].map(name => mesh.skeleton.getBoneByName(name));
  for (const id of requests) {
    let last;
    const action = actionById(id);
    for (let i = 0; i <= 180; i++) {
      const time = previewElapsed(action, i / 180);
      applyMotionPose(mesh, samplePreviewPose(mesh, action, time, time, previewElapsed(action, 1)));
      mesh.updateMatrixWorld(true);
      const angles = wrists.map(wrist => wrist.getWorldQuaternion(new Quaternion()));
      if (last) angles.forEach((q, side) => assert.ok(q.angleTo(last[side]) < .23, id + "@" + i));
      last = angles;
      if (i > 25 && i < 155) continue;
      for (const k of hands) {
        mesh.applyBoneTransform(k, v.fromBufferAttribute(position, k));
        // 裙摆侧缘形似圆台，实测 y=5.25 时半径 3.2，y=5.7 时约 2.95。
        if (v.y > 5.95) continue;
        const radius = 3.2 - .57 * (v.y - 5.25);
        assert.ok(Math.hypot(v.x, v.z) > radius + .05, id + " 手指碰到裙边 @" + i);
      }
    }
  }
});
