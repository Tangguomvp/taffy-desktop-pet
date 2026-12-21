import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { applyMotionPose, sampleActionPose } from "../renderer/pose.mjs";
import { applySeatPose } from "../renderer/seat-pose.mjs";

function model(folder) {
  const raw = readFileSync(new URL("../models/" + folder + "/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  return builder.build(pmx, "");
}

const base = model("taffy1883");
const bone = (mesh, name) => mesh.skeleton.getBoneByName(name);
const pos = (mesh, name) => mesh.worldToLocal(bone(mesh, name).getWorldPosition(new Vector3()));

function frame(mesh, weight, time = 0, swing = "gentle") {
  applyMotionPose(mesh, sampleActionPose(null, time, time));
  applySeatPose(mesh, { weight, time, swing });
}

test("屈膝坐稳，手掌自然搭在裙上，长短裙都能盖住膝盖", () => {
  for (const mesh of [base, model("pmx/nurse")]) {
    frame(mesh, 1);
    const seat = mesh.getObjectByName("taskbarSeat");
    assert.ok(seat.visible && seat.parent === mesh);
    for (const side of ["右", "左"]) {
      const hip = pos(mesh, side + "足D");
      const knee = pos(mesh, side + "ひざD");
      const ankle = pos(mesh, side + "足首D");
      assert.ok(knee.z > hip.z + 2.5 && Math.abs(knee.y - hip.y) < .3);
      assert.ok(ankle.y < knee.y - 2.6 && ankle.y > 2);
      assert.ok(pos(mesh, side === "右" ? "Q_2_22" : "Q_2_2").z > knee.z + .7);
      assert.ok(Math.abs(bone(mesh, side + "肩D").rotation.z) < .05);
      const wrist = pos(mesh, side + "手首");
      const fingertip = pos(mesh, side + "中指先");
      const elbow = pos(mesh, side + "ひじD");
      assert.ok(fingertip.y > hip.y + 1 && fingertip.y < hip.y + 1.65);
      assert.ok(fingertip.sub(wrist).angleTo(wrist.sub(elbow)) < .3);
    }
  }
});

test("静坐保留呼吸，轻晃、活泼两档交替摆腿，鞋跟不蹭凳子", () => {
  const amplitudes = [];
  for (const swing of ["still", "gentle", "lively"]) {
    const knees = [], torso = [];
    for (let i = 0; i <= 40; ++i) {
      frame(base, 1, i / 10, swing);
      const r = bone(base, "右ひざD").rotation.x;
      const l = bone(base, "左ひざD").rotation.x;
      assert.ok(Math.abs(r + l - 2.88) < 1e-6);
      knees.push(r);
      torso.push(bone(base, "上半身").rotation.x);
    }
    amplitudes.push(Math.max(...knees) - Math.min(...knees));
    assert.ok(Math.max(...torso) - Math.min(...torso) > .01);
  }
  assert.equal(amplitudes[0], 0);
  assert.ok(amplitudes[1] > .2 && amplitudes[2] > amplitudes[1] * 1.7);
  const skin = base.geometry.attributes.skinIndex;
  const shoe = new Vector3();
  for (const time of [.35, 1.06]) {
    frame(base, 1, time, "lively");
    const seat = base.getObjectByName("taskbarSeat");
    for (let i = 0; i < skin.count; ++i) {
      if (!/足首D$/.test(base.skeleton.bones[skin.getX(i)].name)) continue;
      base.getVertexPosition(i, shoe);
      assert.ok(shoe.y > 1);
      assert.ok(Math.hypot(shoe.x / 2.79, (shoe.z - seat.position.z) / 1.71) > 1);
    }
  }
});

test("反复坐下再站起只挂一个凳子，恢复裙摆、手腕、腿和朝向", () => {
  frame(base, 0);
  const rest = base.skeleton.bones.map(b => b.matrixWorld.clone());
  for (let i = 0; i < 3; ++i) {
    for (const weight of [.25, .5, 1, 1, .5, .25, 0]) frame(base, weight);
  }
  const seats = base.children.filter(child => child.name === "taskbarSeat");
  assert.equal(seats.length, 1);
  assert.equal(seats[0].visible, false);
  assert.equal(base.rotation.y, 0);
  assert.ok(Math.abs(bone(base, "Q_0_0").rotation.x) < 1e-6);
  assert.equal(bone(base, "Q_2_0").scale.y, 1);
  base.skeleton.bones.forEach((b, i) => assert.ok(b.matrixWorld.equals(rest[i]), b.name));
});
