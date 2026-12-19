import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { BODY_PACK } from "../renderer/body-pack.mjs";
import { measureHandFrames } from "../renderer/arm-ik.mjs";
import { setLegRig } from "../renderer/motion.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
mesh.updateMatrixWorld(true);
const frames = measureHandFrames(mesh);
const bone = name => mesh.skeleton.getBoneByName(name);
const pos = name => bone(name).getWorldPosition(new Vector3());
setLegRig(bone("右ひざD").position.length(), bone("右足首D").position.length());
const feet = ["右", "左"].map((side, i) => ({
  rest: pos(side + "足首D"), side,
  sole: pmx.vertices.flatMap(({ position: [x, y] }, j) => y < .26 && x * (i ? 1 : -1) > 0 ? [j] : []),
}));

function at(id, p) {
  const action = actionById(id), span = previewElapsed(action, 1);
  const pose = samplePreviewPose(mesh, action, p * span, p * span, span);
  applyMotionPose(mesh, pose);
  mesh.updateMatrixWorld(true);
}

test("单脚平衡只在稳住时眨眼，行礼低头时才笑，起身后恢复", () => {
  for (const [id, name, peak] of [["balance", "ウィンク", .43], ["curtsy", "笑い", .52]]) {
    const value = () => mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]];
    at(id, .26);
    assert.equal(value(), 0);
    at(id, peak);
    assert.ok(value() > .8);
    at(id, .8);
    assert.equal(value(), 0);
  }
});

test("五个全身动作均有指节跟随，手腕和肩部保持舒展，支撑脚不随重心滑动", () => {
  const down = new Vector3(0, -1, 0);
  const deg = 180 / Math.PI;
  const v = new Vector3();
  for (const { id, duration } of BODY_PACK) {
    const samples = Math.ceil(duration * .06);
    at(id, 0);
    const relaxed = bone("右小指２").quaternion.clone();
    let change = 0;
    for (let i = 0; i <= samples; i++) {
      at(id, i / samples);
      const info = id + " @" + i;
      change = Math.max(change, relaxed.angleTo(bone("右小指２").quaternion));
      const heights = feet.map(({ sole }) => Math.min(...sole.map(j =>
        mesh.applyBoneTransform(j, v.fromBufferAttribute(mesh.geometry.attributes.position, j)).y
      )));
      const support = heights[0] < heights[1] ? 0 : 1;
      const { side, rest } = feet[support];
      const offset = pos(side + "足首D").sub(rest);
      assert.ok(Math.abs(heights[support]) < .045 && Math.hypot(offset.x, offset.z) < .035, info + " 接地");
      for (const [s, prefix] of [["R", "右"], ["L", "左"]]) {
        const upper = pos(prefix + "ひじD").sub(pos(prefix + "腕D"));
        assert.ok(upper.angleTo(down) * deg < 92, info + " 抬肘");
        const q = bone(prefix + "手首").quaternion;
        const twist = 2 * Math.atan2(frames[s].roll.axis.dot(q), q.w);
        assert.ok(Math.abs(twist) * deg < 84, info + " 旋腕");
      }
    }
    assert.ok(change > .045, id + " 指节应随身体动作收放");
  }
});
