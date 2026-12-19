import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { HEART_ACTIONS } from "../renderer/actions.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";
import { previewElapsed } from "../renderer/pose.mjs";
import { updateActionProps } from "../renderer/action-props.mjs";

test("two hearts wink for just one beat, independently of the smile and the natural blink", () => {
  const mesh = {
    morphTargetDictionary: { "ウィンク":0, "照れ":1, "にこり":2, "まばたき":3 },
    morphTargetInfluences: [0,0,0,0],
  };
  for (const a of HEART_ACTIONS) {
    const span = previewElapsed(a, 1);
    let pulses = 0, closed = false;
    for (let i = 0; i <= 100; i++) {
      const pose = samplePreviewPose(mesh, a, span * i / 100, i / 100, span);
      const [wink, blush, smile, blink] = mesh.morphTargetInfluences;
      if (wink > .9 && !closed) pulses++;
      closed = wink > .9;
      assert.equal(blink, 0);
      if (i === a.phase * 100) {
        assert.ok(closed && blush > .4 && smile > .5);
        assert.ok(Math.abs(pose.gesture.headZ) > .16);
      }
    }
    assert.equal(pulses, 1);
    assert.deepEqual(mesh.morphTargetInfluences, [0,0,0,0]);
  }
});

test("heart follows the appropriate fingertips and disappears when the gesture ends", () => {
  const mesh = new THREE.Group();
  mesh.rotation.y = .52;
  const bones = ["右人指先","左人指先","右親指先"].map((name, i) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.y = 8 + i * 4;
    mesh.add(b);
    return b;
  });
  mesh.skeleton = new THREE.Skeleton(bones);
  for (const a of HEART_ACTIONS) {
    const p = {gestureName:a.id, gestureProgress:a.phase};
    updateActionProps(mesh, p);
    const props = mesh.getObjectByName("gestureProps");
    assert.ok(props.visible && props.getObjectByName("heart").visible);
    const y = props.position.y;
    const second = a.id === "singleHeart" ? bones[2] : bones[1];
    second.position.y += 1;
    updateActionProps(mesh, p);
    assert.ok(Math.abs(props.position.y - y - .5) < 1e-5);
    updateActionProps(mesh, {gestureName:a.id, gestureProgress:.98});
    assert.equal(props.visible, false);
  }
});
