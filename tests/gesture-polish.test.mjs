import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

// 肩膀、上半身和头会分别转动，需要看蒙皮后的手相对五官的位置。
const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const data = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(data, "");
function part(name) {
  const { start, count } = mesh.geometry.groups[data.materials.findIndex(m => m.name === name)];
  return [...new Set(mesh.geometry.index.array.slice(start, start + count))];
}
function boneName(i) {
  const { skinWeights, skinIndices } = data.vertices[i];
  const dominant = skinWeights.indexOf(Math.max(...skinWeights));
  return data.bones[skinIndices[dominant]].name;
}
const sides = ["右", "左"];
const hands = part("Body").filter(i => /^[左右](手首|.*指)/.test(boneName(i)));
const palm = sides.map(side => hands.filter(i => boneName(i).startsWith(side)));
const eyes = [-1, 1].map(sign => part("Eye").filter(i => Math.sign(data.vertices[i].position[0]) === sign));
const mouth = part("KouQiang");
const vertex = i => mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i));
const center = ids => ids.reduce((sum, i) => sum.add(vertex(i)), new Vector3()).divideScalar(ids.length);
const gapXY = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function sample(id, phase) {
  const action = actionById(id);
  const t = previewElapsed(action, phase);
  applyMotionPose(mesh, samplePreviewPose(mesh, action, t, t, previewElapsed(action, 1)));
  mesh.updateMatrixWorld(true);
}

test("打喷嚏时掌心跟着嘴下移，指尖合拢但不交叉", () => {
  for (const phase of [.40, .44, .48, .51, .55, .59, .62]) {
    sample("sneeze", phase);
    const mid = center(hands), lips = center(mouth);
    assert.ok(gapXY(mid, lips) < .12 && mid.z > lips.z);
    const right = Math.max(...palm[0].map(i => vertex(i).x));
    const left = Math.min(...palm[1].map(i => vertex(i).x));
    assert.ok(left > right && left - right < .26);
  }
});

test("躲猫猫偷看时右掌移开，左掌仍挡住眼睛", () => {
  for (const [phase, hidden] of [[.32, [true, true]], [.47, [false, true]], [.57, [true, true]], [.72, [false, false]]]) {
    sample("peekaboo", phase);
    for (let i = 0; i < 2; i++) {
      const hand = center(palm[i]), eye = center(eyes[i]);
      if (hidden[i]) assert.ok(gapXY(hand, eye) < .2 && hand.z > eye.z);
      else assert.ok(gapXY(hand, eye) > 1);
    }
  }
});

test("隔空击掌先压腕再向上击出，猫爪的四次抓握都沿下弧运动", () => {
  sample("highFive", .29);
  const prep = center(palm[1]);
  sample("highFive", .47);
  const hit = center(palm[1]);
  assert.ok(hit.y > prep.y + .5 && hit.z > prep.z + 1.4);
  for (const [side, lift, grab] of [[0, .24, .34], [1, .376, .476], [0, .52, .62], [1, .656, .756]]) {
    sample("kittenPaws", lift);
    const start = center(palm[side]);
    sample("kittenPaws", grab);
    assert.ok(start.y - center(palm[side]).y > .62);
  }
});
