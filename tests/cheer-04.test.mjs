import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { sampleCheerMotion as at } from "../renderer/motion.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

test("猫爪打气由小指带动收拳，左右轮换后一起轻弹，最后点头", () => {
  for (const [side, start, gather, top, after] of [
    ["R", .255, .3, .4, .5], ["L", .49, .535, .62, .72],
  ]) {
    const delta = (t, finger) => at(t)[finger + side] - at(start)[finger + side];
    assert.ok(delta(gather, "pinky") > delta(gather, "index") + .2);
    assert.ok(delta(top, "index") > .75 && delta(after, "index") < .1);
    assert.ok(at(top)["wrist" + side] > .23);
  }
  assert.ok(at(.4).indexR > at(.4).indexL + .7 && at(.62).indexL > at(.62).indexR + .7);
  assert.ok(at(.78).targetYOffset > .2 && at(.78).targetYOffsetL > .2);
  assert.ok(at(.84).headX > at(.78).headX + .08);
});

test("1883 打气时肘尖低于肩膀，手掌随前臂上提，两拳错拍", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(pmx, "");
  const action = actionById("cheer"), span = previewElapsed(action, 1);
  const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());
  for (let i = 0; i <= 100; i++) {
    const t = i * span / 100;
    applyMotionPose(mesh, samplePreviewPose(mesh, action, t, t, span));
    mesh.updateMatrixWorld(true);
    for (const side of ["右", "左"]) {
      const elbow = pos(side + "ひじD"), wrist = pos(side + "手首");
      const hand = pos(side + "手先").sub(wrist);
      assert.ok(pos(side + "腕D").y > elbow.y + .07, side + "耸肘 @" + i);
      assert.ok(hand.angleTo(wrist.sub(elbow)) < .32, side + "折腕 @" + i);
    }
    if (i === 40) assert.ok(pos("右手首").y > pos("左手首").y + .8);
    if (i === 62) assert.ok(pos("左手首").y > pos("右手首").y + .8);
  }
});
