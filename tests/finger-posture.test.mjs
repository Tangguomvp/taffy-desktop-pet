import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Quaternion, Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { applyFingers, measureHandFrames } from "../renderer/arm-ik.mjs";
import { refineHandSurface } from "../renderer/hand-surface.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
const hands = refineHandSurface(mesh);
const frames = measureHandFrames(mesh);
const digits = ["index", "middle", "ring", "pinky"];
const identity = new Quaternion();
function pose(name, weight = 1) {
  const stages = name ? [{ shape: { R: name, L: name }, weight }] : [];
  applyFingers(mesh, frames, stages, { resting: true });
  mesh.updateMatrixWorld(true);
}

// 指尖标记骨的位置和皮肤表面有偏差。用末节骨骼支配、沿该节最远的八个蒙皮点取均值。
function tip({ fingers }, key) {
  const { bone, dir } = fingers[key][2];
  const axis = dir.clone().applyQuaternion(bone.getWorldQuaternion(new Quaternion()));
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const index = mesh.skeleton.bones.indexOf(bone);
  const points = [];
  for (const i of hands) {
    for (let j = i * 4; j < i * 4 + 4; j++) {
      if (skinIndex.array[j] !== index || skinWeight.array[j] < .5) continue;
      points.push(mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i)));
      break;
    }
  }
  assert.ok(points.length >= 8);
  points.sort((a, b) => b.dot(axis) - a.dot(axis));
  return points.slice(0, 8).reduce((sum, v) => sum.add(v), new Vector3()).multiplyScalar(1 / 8);
}

test("待机时四指依次微屈，握拳淡入和淡出不累积旧角度", () => {
  pose();
  for (const { fingers } of [frames.R, frames.L]) {
    const bends = digits.map(k => fingers[k][1].bone.quaternion.angleTo(identity));
    assert.ok(bends[0] > .08 && bends.at(-1) < .31);
    assert.ok(bends.slice(1).every((v, i) => v > bends[i]));
  }
  const index = frames.R.fingers.index[1].bone;
  const rest = index.quaternion.clone();
  pose("fist");
  const closed = index.quaternion.clone();
  pose("fist", .5);
  const halfway = rest.clone().slerp(closed, .5);
  assert.ok(index.quaternion.angleTo(halfway) < 1e-6);
  pose("fist", .5);
  assert.ok(index.quaternion.angleTo(halfway) < 1e-6);
  pose("fist", 0);
  assert.ok(index.quaternion.angleTo(rest) < 1e-6);
});

test("1883 双手握拳时四个指尖落在同一条弧带内，拇指向中指收拢", () => {
  pose("fist");
  for (const frame of [frames.R, frames.L]) {
    const tips = digits.map(key => tip(frame, key));
    const reach = tips.map(v => v.dot(frame.fwd));
    assert.ok(Math.max(...reach) - Math.min(...reach) < .08);
    const gap = tip(frame, "thumb").distanceTo(tips[1]);
    assert.ok(gap > .17 && gap < .34);
    for (const key of digits) {
      const [, middle, end] = frame.fingers[key].map(j => j.bone.quaternion.angleTo(identity));
      assert.ok(middle > .85 && middle < 1.3, key);
      assert.ok(end < .65 * middle, key);
    }
  }
});

test("1883 捧手、挥手和指尖星光的张角依次增加，猫爪介于握拳与放松之间", () => {
  for (const frame of [frames.R, frames.L]) {
    const widths = ["hip", "open", "fan"].map(name => {
      pose(name);
      return tip(frame, "index").distanceTo(tip(frame, "pinky"));
    });
    assert.ok(widths[1] > widths[0] + .06 && widths[2] > widths[1] + .06);
    assert.ok(widths[2] < .89);
    const curl = Object.fromEntries(digits.map(key => [key, 1.6]));
    applyFingers(mesh, frames, [{
      shape: { R: "fan", L: "fan" }, fingerMotion: { R: curl, L: curl }, weight: 1,
    }]);
    mesh.updateMatrixWorld(true);
    const folded = tip(frame, "index").distanceTo(tip(frame, "pinky"));
    assert.ok(folded < widths[1] - .04);
    const reach = ["fist", "kitten", "relaxed"].map(name => {
      pose(name);
      return tip(frame, "middle").dot(frame.fwd);
    });
    assert.ok(reach[1] > reach[0] + .22 && reach[2] > reach[1] + .19);
  }
});
