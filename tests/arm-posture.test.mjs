import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { ARM_IK } from "../renderer/arm-ik.mjs";
import { ACTIONS, IDLE_MOTIONS, actionById } from "../renderer/actions.mjs";
import { sampleWalkMotion } from "../renderer/motion.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
const arms = ["右", "左"].map(prefix => ["肩D", "腕D", "ひじD", "手首", "手捩3", "手先"].map(
  name => mesh.skeleton.getBoneByName(prefix + name)
));
const pos = bone => bone.getWorldPosition(new Vector3());
const angle = (a, b) => a.angleTo(b) * 180 / Math.PI;
const down = new Vector3(0, -1, 0);

function sample(action, t, span) {
  const pose = samplePreviewPose(mesh, action, t, t, span);
  const idle = IDLE_MOTIONS[action.id];
  if (idle?.sampler) pose.body = { ...pose.body, ...idle.sampler(t / span) };
  if (action.id === "jog") pose.walk = sampleWalkMotion(t, 1, true);
  applyMotionPose(mesh, pose);
  mesh.updateMatrixWorld(true);
}

test("手臂解算坐标与 MMDLoader 转换后的 1883 肩、肘、腕一致", () => {
  for (const [i, side] of ["R", "L"].entries()) {
    const { shoulder, upperDir, foreDir, upperLen, foreLen } = ARM_IK[side];
    const rest = bone => new Vector3().fromArray(pmx.bones.find(b => b.name === bone.name).position);
    const [, arm, elbow, wrist] = arms[i];
    assert.ok(rest(arm).distanceTo(shoulder) < .0001);
    assert.ok(rest(elbow).sub(rest(arm)).distanceTo(upperDir.clone().multiplyScalar(upperLen)) < .0001);
    assert.ok(rest(wrist).sub(rest(elbow)).distanceTo(foreDir.clone().multiplyScalar(foreLen)) < .0001);
  }
});

test("待机和单手手势的空闲臂自然下垂，肘部有余量", () => {
  for (const [id, free] of [["idle", arms], ["wave", [arms[1]]], ["peace", [arms[1]]], ["pinkyPromise", [arms[0]]]]) {
    const action = actionById(id);
    const span = previewElapsed(action, 1) || 2;
    sample(action, span * .5, span);
    for (const [, arm, elbow, wrist] of free) {
      const upper = pos(elbow).sub(pos(arm)), fore = pos(wrist).sub(pos(elbow));
      assert.ok(angle(upper, down) < 33, id + " 空闲手臂外抬");
      assert.ok(angle(upper, fore) > 10 && angle(upper, fore) < 28, id + " 肘部过直或过弯");
    }
    if (id === "wave" || id === "peace") assert.ok(pos(arms[0][2]).y < pos(arms[0][1]).y, id + " 抬肘过高");
  }
});

test("菜单、主动互动、跑步和待机小动作全程无翻腕、肩肘跳变或过度折腕", () => {
  const idle = Object.entries(IDLE_MOTIONS).map(([id, spec]) => ({
    ...spec, id, kind: spec.gesture ? "gesture" : "idle",
  }));
  const actions = [...ACTIONS, ...["askPat", "askFish", "careJoy"].map(id => actionById(id)),
    ...idle, { ...actionById("walk"), id: "jog" }];
  const joints = arms.flatMap(bones => bones.slice(0, 5));
  const previous = joints.map(b => b.quaternion.clone());
  for (const action of actions) {
    const span = previewElapsed(action, 1) || (action.duration || 2000) / 1000;
    const steps = Math.ceil(span * 60);
    for (let i = 0; i <= steps; i++) {
      sample(action, i * span / steps, span);
      for (const [j, bone] of joints.entries()) {
        if (i && previous[j].angleTo(bone.quaternion) > .25) {
          assert.fail(`${action.id} 第 ${i} 帧 ${bone.name} 突然反转`);
        }
        previous[j].copy(bone.quaternion);
      }
      for (const [, , elbow, wrist, , tip] of arms) {
        const bend = angle(pos(wrist).sub(pos(elbow)), pos(tip).sub(pos(wrist)));
        // 比心用指尖接触点标定，其余动作让手指跟随前臂方向。
        const limit = action.id === "doubleHeart" ? 50 : 38;
        if (!(bend < limit)) assert.fail(`${action.id} 第 ${i} 帧 ${wrist.name} 折腕 ${bend.toFixed(1)}°`);
      }
    }
  }
});
