import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const data = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(data, "");
const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());

function sample(id, phase) {
  const action = actionById(id), t = previewElapsed(action, phase);
  const pose = samplePreviewPose(mesh, action, t, t, previewElapsed(action, 1));
  applyMotionPose(mesh, pose);
  mesh.updateMatrixWorld(true);
  return pose.gesture;
}

test("指尖星光的两轮波浪都由右腕领起、左腕跟进，前后和高低同时错拍", () => {
  for (const [phase, first, next] of [[.32,"右","左"], [.43,"左","右"], [.53,"右","左"], [.64,"左","右"]]) {
    sample("twinkle", phase);
    const lead = pos(first + "手首"), follow = pos(next + "手首");
    assert.ok(lead.y > follow.y + .29 && lead.z > follow.z + .34, "双手重叠 @" + phase);
  }
});

test("指尖星光展示手型时保持肘低于肩、掌心朝前，手腕没有明显侧折", () => {
  const id = "twinkle";
  for (let i = 26; i <= 74; i++) {
    sample(id, i / 100);
    for (const side of ["右", "左"]) {
      const elbow = pos(side + "ひじD"), wrist = pos(side + "手首");
      const fore = wrist.clone().sub(elbow).normalize();
      const hand = pos(side + "手先").sub(wrist).normalize();
      const across = pos(side + "人指１").sub(pos(side + "小指１")).projectOnPlane(hand).normalize();
      const normal = across.clone().cross(hand).multiplyScalar(side === "右" ? 1 : -1);
      const at = id + " " + side + " @" + i + "%";
      assert.ok(elbow.y < pos(side + "腕D").y - .14, at + " 肘部过高");
      assert.ok(normal.z > .88, at + " 掌心偏转");
      assert.ok(Math.abs(fore.dot(across)) < Math.sin(.3), at + " 腕部侧偏");
    }
  }
});
