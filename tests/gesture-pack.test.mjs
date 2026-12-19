import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { GESTURE_PACK } from "../renderer/gesture-pack.mjs";
import { GESTURE_REST, actionById, gestureDuration, gestureMotion } from "../renderer/actions.mjs";
import { EMOTIONS } from "../renderer/expressions.mjs";
import {
  ARM_IK, gesturePalm, gestureShape, gestureTargets, resolveGesture, resolveHands, solveArmIK,
} from "../renderer/arm-ik.mjs";

const wrists = (id, p) => gestureTargets(id, gestureMotion(id, p));

test("新手势都有表情、动作时长、有效预览相位和一致的起止姿势", () => {
  for (const { id, arms, phase, duration } of GESTURE_PACK) {
    const action = actionById(id);
    assert.equal(action.gesture, id);
    assert.ok(EMOTIONS[action.emotion]);
    assert.equal(gestureDuration(id), duration);
    assert.equal(gestureMotion(id, phase).weight, 1);
    assert.equal(!!wrists(id, phase).R, arms !== "left");
    assert.equal(!!wrists(id, phase).L, arms !== "right");
    for (const t of [-1, 0, 1, 2]) assert.deepEqual(gestureMotion(id, t), GESTURE_REST);
  }
});

test("双手独立跟踪可达的动态手位，抬落过程中肘关节没有翻转", () => {
  for (const { id } of GESTURE_PACK) {
    let last;
    const palm = gesturePalm(id);
    for (let i = 0; i <= 300; i++) {
      const pose = gestureMotion(id, i / 300);
      const target = gestureTargets(id, pose);
      const solved = resolveGesture(id, pose);
      assert.ok(Object.values(pose).every(Number.isFinite));
      assert.ok(pose.weight <= 1 && pose.weight >= 0);
      if (target.R && target.L) assert.ok(target.L.x - target.R.x > 1.1, id);
      for (const s of ["R", "L"]) {
        if (!target[s]) continue;
        const { shoulder, upperLen, foreLen } = ARM_IK[s];
        const tag = id + "/" + s + "@" + i;
        assert.ok(target[s].distanceTo(shoulder) < 0.95 * (upperLen + foreLen), tag);
        const forward = new Vector3().copy(palm["finger" + s] || palm.finger).normalize();
        assert.ok(solved[s].forearmDir.dot(forward) > 0.5, tag);
        if (last) {
          for (const joint of ["upper", "elbow"]) {
            for (const axis of ["x", "y", "z"]) {
              assert.ok(Math.abs(solved[s][joint][axis] - last[s][joint][axis]) < 0.09, tag);
            }
          }
        }
      }
      last = solved;
    }
  }
});

test("击掌向前发力再收肘，灵感来了单独竖起食指", () => {
  const contact = wrists("highFive", 0.47).L;
  assert.equal(gestureShape("highFive").L, "open");
  assert.ok(contact.z - wrists("highFive", 0.29).L.z > 0.8);
  assert.ok(contact.z - wrists("highFive", 0.67).L.z > 0.8);
  assert.equal(gestureShape("eureka").R, "point");
  assert.ok(wrists("eureka", 0.44).R.y - wrists("eureka", 0.27).R.y > 0.85);
});

test("躲猫猫双手合拢、单眼偷看、再合拢，最后双手一起打开", () => {
  const hide = wrists("peekaboo", 0.32);
  const peek = wrists("peekaboo", 0.47);
  const again = wrists("peekaboo", 0.57);
  const reveal = wrists("peekaboo", 0.71);
  assert.ok(hide.R.x - peek.R.x > 0.8);
  assert.ok(hide.L.distanceTo(peek.L) < 0.1);
  assert.ok(hide.R.distanceTo(again.R) < 0.1);
  assert.ok(reveal.R.x < -2.5 && reveal.L.x > 2.5);
});

test("双掌捧送时靠拢前伸，摊手时手腕向外并分两次抬高", () => {
  const gift = wrists("offer", 0.55);
  const first = wrists("puzzled", 0.34);
  const second = wrists("puzzled", 0.59);
  assert.ok(gift.L.x - gift.R.x < 1.9 && gift.L.z > 2.9 && gift.R.z > 2.9);
  assert.ok(gift.L.z - wrists("offer", 0.31).L.z > 0.65);
  assert.ok(first.L.x - first.R.x > 6.4);
  assert.ok(first.R.y - first.L.y > 0.45 && second.L.y - second.R.y > 0.45);
});

test("捧送时双肘外展让开领结，保持手腕位置，其他动作仍用默认肘向", () => {
  const pose = gestureMotion("offer", 0.55);
  const gift = gestureTargets("offer", pose);
  const opened = resolveGesture("offer", pose);
  const standard = resolveHands(gift);
  for (const s of ["R", "L"]) {
    const { shoulder, upperLen, foreLen } = ARM_IK[s];
    const { elbowPos } = opened[s];
    assert.ok(Math.abs(elbowPos.x) > Math.abs(standard[s].elbowPos.x) + 0.08);
    assert.ok(Math.abs(elbowPos.distanceTo(shoulder) - upperLen) < 1e-6);
    assert.ok(Math.abs(elbowPos.distanceTo(gift[s]) - foreLen) < 1e-6);
    assert.deepEqual(standard[s].elbowPos, solveArmIK(s, gift[s]).elbowPos);
  }
});
