import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { angularVelocity, createSecondaryRig } from "../renderer/secondary.mjs";

function makeRig({ hair = true, panels = 24 } = {}) {
  const mesh = new THREE.Group();
  const bones = [];
  const add = (parent, name, x = 0, y = 0, z = 0) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    bones.push(bone);
    return bone;
  };
  const waist = add(mesh, "下半身", 0, 7.7, 0.57);
  const head = add(mesh, "頭", 0, 10.9, 0);
  const lock = hair && add(head, "Hair_1_14", 0, -1, 0);
  const skirt = [];
  for (let i = 0; i < panels; ++i) {
    const a = i * Math.PI / 12;
    const x = Math.sin(a), z = Math.cos(a);
    const root = add(waist, "Q_0_" + i, 1.5 * x, 0, 1.5 * z - 0.16);
    const mid = add(root, "Q_1_" + i, 0.4 * x, -1.2, 0.4 * z);
    const hem = add(mid, "Q_2_" + i, 0.4 * x, -1.2, 0.4 * z);
    skirt.push({ root, mid, hem });
  }
  mesh.skeleton = { bones };
  const rig = createSecondaryRig(THREE, mesh);
  const step = (dt = 1 / 60, drive = 1) => rig.update(dt, drive);
  step();
  return { rig, mesh, head, lock, waist, skirt, step };
}

test("angular velocity takes the short arc across a quaternion sign change", () => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.05);
  const negated = new THREE.Quaternion(-q.x, -q.y, -q.z, -q.w);
  const velocity = angularVelocity(new THREE.Quaternion(), negated, 1 / 60);
  assert.ok(Math.abs(velocity.y - 3) < 1e-6);
});

test("hair keeps momentum on the first frame after a sudden turn reversal", () => {
  const { head, lock, step } = makeRig({ panels: 0 });
  for (let i = 0; i < 12; ++i) {
    head.rotation.y += 0.05;
    step();
  }
  const before = lock.rotation.y;
  assert.ok(before < -0.02);
  head.rotation.y -= 0.05;
  step();
  assert.ok(lock.rotation.y < 0);
  assert.ok(Math.abs(lock.rotation.y - before) < 0.012);
});

test("all skirt panels trail a turn tangentially, with no vertical kick or waist drift", () => {
  const { mesh, waist, skirt, step } = makeRig({ hair: false });
  const inWaist = (bone) => waist.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
  const starts = skirt.map(({ root, hem }) => ({ top: inWaist(root), end: inWaist(hem) }));
  for (let i = 0; i < 40; ++i) {
    mesh.rotation.y += 0.18;
    step(1 / 60, 0.35);
  }
  skirt.forEach(({ root, mid, hem }, i) => {
    const d = inWaist(hem).sub(starts[i].end);
    const a = i * Math.PI / 12;
    assert.ok(d.x * Math.cos(a) - d.z * Math.sin(a) < -0.04, "panel " + i);
    assert.ok(Math.abs(d.y) < 0.01);
    assert.ok(inWaist(root).distanceTo(starts[i].top) < 1e-8);
    const turn = root.quaternion.clone().multiply(mid.quaternion);
    assert.ok(turn.angleTo(new THREE.Quaternion()) < 3 * Math.PI / 180);
  });
  for (let i = 0; i < 90; ++i) step(1 / 30);
  assert.ok(skirt.every(({ root }) => Math.abs(root.rotation.z) < 1e-5));
});

test("weight transfer drives the skirt, reset restores rest and clears the velocity history", () => {
  const { rig, head, lock, waist, skirt, step } = makeRig();
  for (let i = 0; i < 18; ++i) {
    waist.position.x += 0.01;
    head.position.y += 0.02;
    step();
  }
  assert.ok(skirt.every(({ root }) => root.rotation.z < -0.005));
  assert.ok(Math.abs(lock.rotation.x) > 0.001);
  rig.reset();
  head.position.y -= 1;
  waist.position.x = 0;
  for (let i = 0; i < 10; ++i) step();
  assert.ok(skirt.every(({ root, mid }) => root.quaternion.w === 1 && mid.quaternion.w === 1));
  assert.equal(lock.quaternion.w, 1);
});

test("an unrelated partial Q chain on an imported model stays untouched", () => {
  const { rig, mesh, skirt, step } = makeRig({ hair: false, panels: 1 });
  mesh.rotation.y = 0.5;
  step();
  assert.equal(rig.enabled, false);
  assert.equal(skirt[0].root.quaternion.w, 1);
});

test("30 Hz and 60 Hz produce comparable hair and skirt motion", () => {
  function sample(fps) {
    const { head, waist, skirt, lock, step } = makeRig();
    const poses = [];
    for (let i = 1; i <= fps; ++i) {
      const phase = 7.4 * i / fps;
      head.rotation.y = 0.2 * Math.sin(phase);
      waist.rotation.y = 0.06 * Math.sin(phase);
      waist.position.x = 0.03 * Math.cos(phase) - 0.03;
      step(1 / fps);
      if (i % (fps / 30) === 0) poses.push(lock.rotation.y, skirt[0].root.rotation.z);
    }
    return poses;
  }
  const slow = sample(30), fast = sample(60);
  assert.ok(slow.every((value, i) => Math.abs(value - fast[i]) < 0.002));
});
