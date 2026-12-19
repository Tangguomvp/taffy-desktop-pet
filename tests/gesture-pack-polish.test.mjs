import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById, gestureMotion } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

test("击掌时才眨眼，偷看、指天、捧送和摊手的手指按节拍开合", () => {
  const prep = gestureMotion("highFive", .39);
  const hit = gestureMotion("highFive", .47);
  assert.ok(prep.indexL < .03 && prep.pinkyL > .2 && hit.pinkyL < .01);
  assert.ok(hit.wink > .98 && !gestureMotion("highFive", .29).wink && !gestureMotion("highFive", .62).wink);
  const peek = gestureMotion("peekaboo", .46);
  assert.ok(peek.pinkyR > .15 && !peek.pinkyL);
  assert.ok(gestureMotion("eureka", .25).indexR > 1 && !gestureMotion("eureka", .45).indexR);
  const draw = gestureMotion("offer", .35), present = gestureMotion("offer", .54);
  for (const s of ["R", "L"]) {
    assert.ok(draw["pinky" + s] > draw["index" + s] && present["index" + s] < 0);
  }
  const first = gestureMotion("puzzled", .34), second = gestureMotion("puzzled", .59);
  assert.ok(first.indexR < -.15 && !first.indexL && second.indexL < -.15 && !second.indexR);
});

test("1883 实际骨骼在举掌和收手全程保持低肘，手腕顺着前臂", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const data = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(data, "");
  const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());
  const down = new Vector3(0, -1, 0);
  for (const id of ["highFive", "peekaboo", "eureka", "offer", "puzzled"]) {
    const action = actionById(id), span = previewElapsed(action, 1);
    for (let i = 0; i <= 100; i++) {
      const t = span * i / 100;
      applyMotionPose(mesh, samplePreviewPose(mesh, action, t, t, span));
      mesh.updateMatrixWorld(true);
      for (const s of ["右", "左"]) {
        const elbow = pos(s + "ひじD"), wrist = pos(s + "手首");
        const arm = elbow.clone().sub(pos(s + "腕D"));
        const palm = pos(s + "中指１").sub(wrist);
        assert.ok(arm.angleTo(down) < 92 * Math.PI / 180, id + s + "抬肘 @" + i);
        assert.ok(palm.angleTo(wrist.sub(elbow)) < 34 * Math.PI / 180, id + s + "折腕 @" + i);
      }
    }
  }
});
