import test from "node:test";
import assert from "node:assert/strict";
import { Bone, Group, Skeleton, Vector3 } from "three";
import { CUTE_GESTURES } from "../renderer/cute-gestures.mjs";
import { GESTURE_REST, actionById, gestureMotion } from "../renderer/actions.mjs";
import { ARM_IK, gestureTargets, HAND_SHAPES } from "../renderer/arm-ik.mjs";
import { applyMotionPose, armStagesForPose, previewElapsed, sampleActionPose } from "../renderer/pose.mjs";
import { EMOTION_POSE } from "../renderer/expressions.mjs";

function poseAt(id, p) {
  const action = actionById(id);
  return sampleActionPose(action, previewElapsed(action, p), 0);
}

test("可爱手势的动态腕向沿前臂延伸，双手保持在肘关节可达范围内", () => {
  for (const { id, phase, arms } of CUTE_GESTURES) {
    const spec = actionById(id);
    assert.equal(spec.gesture, id);
    assert.equal(gestureMotion(id, phase).weight, 1);
    for (const p of [0, 1]) assert.deepEqual(gestureMotion(id, p), GESTURE_REST);
    let last;
    for (let i = 1; i < 240; i++) {
      const pose = poseAt(id, i / 240);
      assert.ok(Object.values(pose.gesture).every(Number.isFinite));
      if (pose.gesture.weight <= .001) continue;
      const [stage] = armStagesForPose(pose);
      const wrists = gestureTargets(id, pose.gesture);
      for (const side of ["R", "L"]) {
        assert.equal(!!wrists[side], arms !== (side === "R" ? "left" : "right"));
        if (!wrists[side]) continue;
        const { shoulder, upperLen, foreLen } = ARM_IK[side];
        assert.ok(wrists[side].distanceTo(shoulder) < .95 * (upperLen + foreLen), id);
        const aim = new Vector3().copy(stage.palm["finger" + side] || stage.palm.finger).normalize();
        assert.ok(stage.solved[side].forearmDir.dot(aim) > .6, id);
        assert.ok(HAND_SHAPES[stage.shape[side]]);
        if (!last) continue;
        for (const joint of ["upper", "elbow"]) {
          for (const axis of ["x", "y", "z"]) {
            const jump = stage.solved[side][joint][axis] - last.solved[side][joint][axis];
            assert.ok(Math.abs(jump) < .08, id + "/" + joint + axis);
          }
        }
      }
      last = stage;
    }
  }
});

test("喵喵挠先伸腕再由小指带动抓握，左右交替两轮", () => {
  const first = gestureMotion("kittenPaws", .29);
  assert.ok(first.pinkyR > first.middleR && first.middleR > first.indexR);
  for (const [phase, active, resting] of [[.34, "R", "L"], [.475, "L", "R"], [.62, "R", "L"], [.76, "L", "R"]]) {
    const [stage] = armStagesForPose(poseAt("kittenPaws", phase));
    assert.ok(stage.fingerMotion[active].index > .6 && stage.fingerMotion[resting].index < -.6);
    assert.ok(stage.palm["finger" + active].z > stage.palm["finger" + resting].z + .3);
  }
});

test("拉钩先展示左手小指，送到面前连勾两次", () => {
  const hook = p => gestureMotion("pinkyPromise", p);
  const hold = hook(actionById("pinkyPromise").phase);
  assert.ok(hold.targetZOffsetL > .8 && hold.pinkyL === 0);
  assert.ok(hook(.48).pinkyL > .5 && hook(.555).pinkyL < .01 && hook(.63).pinkyL > .5);
});

test("指尖星光的波浪按手指与左右手错峰，手腕随节奏摆动", () => {
  const a = gestureMotion("twinkle", .61);
  assert.ok(a.indexR < a.middleR && a.middleR < a.pinkyR);
  assert.ok(a.indexL > a.middleL && a.middleL > a.pinkyL);
  const rolls = [.35, .45].map(p => gestureMotion("twinkle", p));
  assert.ok(rolls[0].wristR * rolls[1].wristR < 0);
});

test("喵喵挠和指尖星光抬落时，表情不会额外把手臂向外弹开", () => {
  const mesh = new Group();
  const arms = ["右腕D", "左腕D"].map(name => {
    const bone = new Bone();
    bone.name = name;
    mesh.add(bone);
    return bone;
  });
  mesh.skeleton = new Skeleton(arms);
  for (const id of ["kittenPaws", "twinkle"]) {
    for (const p of [.05, .95]) {
      const pose = poseAt(id, p);
      applyMotionPose(mesh, pose);
      const neutral = arms.map(arm => arm.rotation.z);
      pose.expression = EMOTION_POSE[pose.spec.emotion];
      applyMotionPose(mesh, pose);
      assert.deepEqual(arms.map(arm => arm.rotation.z), neutral);
    }
  }
});
