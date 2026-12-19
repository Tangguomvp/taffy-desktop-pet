import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { actionById } from "../renderer/actions.mjs";
import { applyMotionPose, armStagesForPose, sampleActionPose } from "../renderer/pose.mjs";
import { createActionFade } from "../renderer/fade.mjs";

function model() {
  const mesh = new THREE.Group();
  const bone = name => {
    const b = new THREE.Bone();
    b.name = name;
    mesh.add(b);
    return b;
  };
  mesh.skeleton = new THREE.Skeleton(["センター", "センター++", "上半身", "右足D", "右ひざD", "右足首D"].map(bone));
  return mesh;
}
const sample = (id, time) => sampleActionPose(actionById(id), time, 0.2);

test("全身重心使用实际根骨，保留初始位移，多帧不漂移", () => {
  const mesh = model();
  const center = mesh.skeleton.getBoneByName("センター++");
  center.position.set(1, 9, 2);
  const p = sample("bow", 1.15);
  for (let i = 0; i < 100; i++) applyMotionPose(mesh, p);
  assert.ok(Math.abs(center.position.y - 9 - p.body.centerY - p.idle.centerY) < 1e-6);
  assert.equal(center.position.z, 2);
  assert.equal(mesh.skeleton.getBoneByName("センター").position.y, 0);
});

test("跺脚抬膝朝前，同时握拳，结束时释放", () => {
  const mesh = model();
  const p = sample("stomp", 0.3);
  applyMotionPose(mesh, p);
  assert.ok(mesh.skeleton.getBoneByName("右足D").rotation.x < 0);
  assert.ok(mesh.skeleton.getBoneByName("右ひざD").rotation.x > 0);
  assert.equal(armStagesForPose(p)[0].shape.L, "fist");
  assert.equal(armStagesForPose(sample("stomp", 1)).length, 0);
});

test("手举到一半切换动作，残影沿用实际幅度", () => {
  const original = sample("wave", 0.31);
  const p = sample("idle", 0);
  p.fade = createActionFade();
  p.fade.capture("gesture", original.gesture, { name: "wave" });
  const start = armStagesForPose(p)[0].weight;
  assert.ok(start > 0 && start < 0.95);
  assert.equal(start, original.gesture.weight);
  p.fade.tick(0.09);
  assert.ok(Math.abs(armStagesForPose(p)[0].weight - start / 2) < 1e-6);
});
