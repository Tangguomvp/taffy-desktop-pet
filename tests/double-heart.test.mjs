import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { refineHandSurface } from "../renderer/hand-surface.mjs";
import { actionById, gestureMotion, GESTURE_REST } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed, sampleActionPose } from "../renderer/pose.mjs";
import { DOUBLE_HEART } from "../renderer/double-heart.mjs";

test("双手先合再送出，歪头单眼眨一次，收手时眨眼和关节回到静息", () => {
  const at = p => gestureMotion(DOUBLE_HEART.id, p);
  for (const p of [0, 1]) assert.deepEqual(at(p), GESTURE_REST);
  assert.ok(at(.29).targetXOffset < -.25 && at(.29).targetXOffsetL > .25);
  assert.ok(at(.38).targetZOffset < at(.52).targetZOffset);
  assert.ok(Math.abs(at(.52).headZ) > .17);
  assert.equal(at(DOUBLE_HEART.phase).wink, 1);
  assert.equal(at(.39).wink, 0);
  assert.equal(at(.65).wink, 0);
  let peaks = 0, last = 0;
  for (let i = 0; i <= 200; i++) {
    const { wink = 0 } = at(i / 200);
    assert.ok(wink >= 0 && wink <= 1);
    if (wink > .5 && last <= .5) peaks++;
    last = wink;
  }
  assert.equal(peaks, 1);
});

test("双手比心在 1883 实际网格上留下两个圆弧，上下两对指尖相接", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(pmx, "");
  const hands = refineHandSurface(mesh);
  const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
  const bone = name => mesh.skeleton.getBoneByName(name);
  const point = name => bone(name).getWorldPosition(new Vector3());
  const action = actionById("doubleHeart");
  // 指尖辅助骨可能位于皮肤前方或后方。接触间距要在实际蒙皮顶点上测量。
  const tipVertices = new Map();
  for (const i of hands) {
    let best = i * 4;
    for (let j = best + 1; j < i * 4 + 4; ++j) {
      if (skinWeight.array[j] > skinWeight.array[best]) best = j;
    }
    const name = mesh.skeleton.bones[skinIndex.array[best]].name;
    if (!/^[左右](人指３|親指２)$/.test(name)) continue;
    if (!tipVertices.has(name)) tipVertices.set(name, []);
    tipVertices.get(name).push(i);
  }
  const tip = name => tipVertices.get(name).map(i =>
    mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i)));
  for (const p of [.4, .52, .66]) {
    const t = previewElapsed(action, p);
    applyMotionPose(mesh, sampleActionPose(action, t, t));
    mesh.updateMatrixWorld(true);
    for (const digit of ["人指３", "親指２"]) {
      const r = tip("右" + digit), l = tip("左" + digit);
      const gap = Math.min(...r.map(a => Math.min(...l.map(b => a.distanceTo(b)))));
      assert.ok(gap < .04, digit + " 间距 " + gap);
    }
    for (const side of ["右", "左"]) {
      const arc = point(side + "人指２"), valley = point(side + "人指先");
      assert.ok(arc.y - valley.y > .09);
      assert.ok(valley.y - point(side + "親指先").y > .38);
      assert.ok(Math.abs(arc.x) > .17);
    }
  }
});
