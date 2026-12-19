import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById, gestureMotion } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

test("比心先卷小指再合指，拉钩和挠爪时拇指晚一拍收拢", () => {
  const both = gestureMotion("doubleHeart", .237);
  for (const s of ["R", "L"]) {
    assert.ok(both["pinky" + s] > both["ring" + s] && both["middle" + s] > both["index" + s]);
  }
  const one = gestureMotion("singleHeart", .176);
  assert.ok(one.pinkyR > one.ringR && one.ringR > one.middleR);
  assert.ok(one.headY < -.1 && gestureMotion("singleHeart", .48).headY > 0);
  const hook = p => gestureMotion("pinkyPromise", p);
  assert.ok(hook(.175).pinkyL > .6 && hook(.4).pinkyL === 0);
  assert.ok(hook(.5).thumbL > hook(.45).thumbL && hook(.5).targetZOffsetL < hook(.45).targetZOffsetL);
  const paw = p => gestureMotion("kittenPaws", p);
  assert.ok(paw(.29).thumbR < 0 && paw(.38).thumbR > .3);
});

test("1883 比心、挠爪和拉钩时不耸肘，分开手掌时保持腕部舒展", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(pmx, "");
  const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());
  for (const id of ["doubleHeart", "singleHeart", "kittenPaws", "pinkyPromise"]) {
    const action = actionById(id), span = previewElapsed(action, 1);
    for (let i = 0; i <= 100; ++i) {
      const t = span * i / 100;
      applyMotionPose(mesh, samplePreviewPose(mesh, action, t, t, span));
      mesh.updateMatrixWorld(true);
      for (const side of ["右", "左"]) {
        const elbow = pos(side + "ひじD"), wrist = pos(side + "手首");
        const label = id + " " + side + " @" + i;
        assert.ok(pos(side + "腕D").y - elbow.y > .28, label);
        const bend = pos(side + "手先").sub(wrist).angleTo(wrist.sub(elbow)) * 180 / Math.PI;
        assert.ok(bend < (id === "doubleHeart" ? 38 : 19), label + " 折腕 " + bend);
      }
    }
  }
});
