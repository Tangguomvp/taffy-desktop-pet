import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { actionById, CUTE_ACTIONS, gestureMotion } from "../renderer/actions.mjs";
import { armStagesForPose, previewElapsed, sampleActionPose } from "../renderer/pose.mjs";
import { createActionFade } from "../renderer/fade.mjs";
import { handMask } from "../renderer/hand-shading.mjs";

test("finger curves, wrist direction and interruption all sample the same pose", () => {
  for (const spec of CUTE_ACTIONS) {
    const p = spec.id === "pinkyPromise" ? .48 : .341;
    const pose = sampleActionPose(spec, previewElapsed(spec,p), 1);
    const stage = armStagesForPose(pose)[0];
    assert.ok(stage.fingerMotion, spec.id);
    for (const side of ["R", "L"]) {
      const aim = stage.palm["finger" + side];
      if (aim) assert.ok([aim.x,aim.y,aim.z].every(Number.isFinite));
    }
    const fade = createActionFade();
    fade.capture("gesture", pose.gesture, { name: spec.id });
    fade.tick(0.08);
    const tail = armStagesForPose({ ...sampleActionPose(null, 0, 1), fade })[0];
    assert.deepEqual(tail.fingerMotion, stage.fingerMotion);
    assert.deepEqual(tail.palm, stage.palm);
    assert.ok(tail.weight < stage.weight && tail.weight > 0);
  }
});

test("older gestures have independent finger timing", () => {
  const wave = gestureMotion("wave", .42);
  assert.ok(wave.pinkyR !== wave.indexR);
  const peace = gestureMotion("peace", .29);
  assert.ok(peace.indexR === 0 && peace.middleR > 0);
  const recoil = gestureMotion("highFive", .6);
  assert.ok(recoil.pinkyL > recoil.indexL && recoil.indexL > 0);
  assert.equal(armStagesForPose(sampleActionPose(actionById("wave"), 0, 0)).length, 0);
});

test("shading mask stays off the face and fades in from the wrist", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(5 * 3), 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([
    0,0,0,0, 1,0,0,0, 1,0,0,0, 2,0,0,0, 3,0,0,0,
  ], 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([
    1,0,0,0, .5,.5,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0,
  ], 4));
  const bones = ["頭","右手首","左小指１","右親指２"].map(name => ({name}));
  const mask = handMask({geometry, skeleton:{bones}}, [1,2,3,4]);
  assert.equal(mask.getX(0), 0);
  assert.ok(mask.getX(1) < 1 && mask.getX(1) > 0);
  assert.equal(mask.getX(2), 1);
  assert.equal(mask.getY(3), 1);
  assert.equal(mask.getZ(3), 0);
  assert.equal(mask.getZ(4), 1);
});
