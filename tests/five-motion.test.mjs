import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { setLegRig, spinDuration } from "../renderer/motion.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
const bone = name => mesh.skeleton.getBoneByName(name);
const point = name => mesh.worldToLocal(bone(name).getWorldPosition(new Vector3()));
setLegRig(bone("右ひざD").position.length(), bone("右足首D").position.length());
const feet = ["右", "左"].map((side, i) => {
  const name = side + "足首D";
  const ids = pmx.vertices.flatMap(({ position: [x,y] }, j) => y < .26 && x * (i ? 1 : -1) > 0 ? [j] : []);
  return { name, rest: point(name), ids };
});

function frame(id, p) {
  const action = actionById(id), span = previewElapsed(action, 1), t = span * p;
  const pose = samplePreviewPose(mesh, action, t, t, span);
  applyMotionPose(mesh, pose);
  mesh.updateMatrixWorld(true);
  return pose;
}

test("04 两次笑眼之间会睁眼，27 回正后才笑，切换时恢复眼神", () => {
  const smile = (id, p) => {
    frame(id, p);
    return mesh.morphTargetInfluences[mesh.morphTargetDictionary["笑い"]];
  };
  assert.ok(smile("cheer", .40) > .9);
  assert.equal(smile("cheer", .58), 0);
  assert.ok(smile("cheer", .78) > .9);
  assert.equal(smile("spin", .31), 0);
  assert.ok(smile("spin", .85) > .9);
  assert.equal(smile("idle", 0), 0);
});

test("10 星光跟随指尖，切换到比心和待机时不会残留或反复创建", () => {
  frame("twinkle", .31);
  const group = mesh.getObjectByName("gestureProps");
  const lights = group.getObjectByName("fingertipLights");
  assert.equal(lights.children.length, 6);
  for (const [p, i, side] of [[.31, 0, "右"], [.39, 3, "左"], [.51, 0, "右"], [.59, 3, "左"]]) {
    frame("twinkle", p);
    assert.ok(group.visible && lights.visible && lights.children[i].visible);
    const offset = lights.children[i].position.clone().sub(point(side + "人指先"));
    assert.ok(offset.y > .2 && offset.length() < .75);
    if (p === .31) assert.ok(!lights.children[3].visible);
  }
  frame("doubleHeart", .5);
  const heart = group.getObjectByName("heart");
  assert.ok(heart.visible && !lights.visible);
  frame("twinkle", .54);
  assert.ok(lights.visible && !heart.visible);
  assert.equal(group.getObjectByName("fingertipLights"), lights);
  frame("idle", 0);
  assert.ok(!group.visible);
});

test("21 交替换重心，支撑脚不跟胯横滑，21 和 27 至少有一只鞋底贴地", () => {
  const vertex = new Vector3();
  const loads = new Set();
  for (const id of ["dance", "spin"]) {
    const frames = Math.ceil(previewElapsed(actionById(id), 1) * 60);
    for (let i = 0; i <= frames; i++) {
      frame(id, i / frames);
      const heights = feet.map(({ ids }) => Math.min(...ids.map(j =>
        mesh.applyBoneTransform(j, vertex.fromBufferAttribute(mesh.geometry.attributes.position, j)).y
      )));
      const support = heights[0] < heights[1] ? 0 : 1;
      assert.ok(Math.abs(heights[support]) < .042, id + " 鞋底偏离地面 @" + i);
      if (id !== "dance") continue;
      const { name, rest } = feet[support];
      const offset = point(name).sub(rest);
      assert.ok(Math.hypot(offset.x, offset.z) < .045, "支撑脚偏移 @" + i);
      if (Math.abs(heights[1] - heights[0]) > .11) {
        assert.ok(point("センター++").x * rest.x > 0, "重心在悬空脚一侧 @" + i);
        loads.add(support);
      }
    }
  }
  assert.equal(loads.size, 2);
});

test("27 预备反转、双臂先后张开，整圈减速回正，预览与实播使用同一时长", () => {
  assert.equal(previewElapsed(actionById("spin"), 1), spinDuration());
  assert.ok(frame("spin", .14).facing < -.12);
  assert.ok(frame("spin", .2).spin.armLead > .05);
  let yaw = 0, peak = 0;
  for (let i = 1; i <= 240; i++) {
    const pose = frame("spin", i / 240);
    const speed = (pose.facing - yaw) * 240 / spinDuration();
    peak = Math.max(peak, Math.abs(speed));
    if (i > 202) assert.ok(Math.abs(speed) < .001);
    yaw = pose.facing;
  }
  assert.ok(peak * 180 / Math.PI < 430);
  assert.ok(Math.abs(yaw - Math.PI * 2) < 1e-7);
});
