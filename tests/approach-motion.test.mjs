import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { applyMotionPose, sampleActionPose } from "../renderer/pose.mjs";
import {
  WALK_STEP_RATE, BRISK_STEP_RATE, getLegRig, setLegRig,
  sampleWalkMotion, facingYawForDirection,
} from "../renderer/motion.mjs";

test("小跑加快步频、屈肘前倾，肩颈反向补偿，起停与跨周期时连续", () => {
  assert.ok(BRISK_STEP_RATE > WALK_STEP_RATE);
  const walk = sampleWalkMotion(0);
  const trot = sampleWalkMotion(0, 1, true);
  assert.ok(trot.elbowR > walk.elbowR + .25);
  assert.ok(trot.bodyX > walk.bodyX && trot.headX < 0);
  for (const brisk of [true, false]) {
    const period = 2 / (brisk ? BRISK_STEP_RATE : WALK_STEP_RATE);
    for (const w of [0, .1, .5, 1]) {
      const start = sampleWalkMotion(0, w, brisk);
      const end = sampleWalkMotion(period - .00001, w, brisk);
      for (const key of Object.keys(start)) {
        assert.ok(Math.abs(start[key] - end[key]) < .001, key);
        if (!w) assert.ok(Math.abs(start[key]) < 1e-8, key);
      }
      const yaw = facingYawForDirection(1, w, brisk);
      assert.ok(Math.abs(yaw - w * facingYawForDirection(1, 1, brisk)) < 1e-8);
      for (let i = 0; i < 120; i++) {
        const pose = sampleWalkMotion(period * i / 120, w, brisk);
        assert.ok(Math.abs(pose.upperY + pose.headY) < .03);
        assert.ok(pose.kneeL <= 0 && pose.kneeR <= 0);
        assert.ok(Math.abs(pose.ankleR - pose.kneeR - pose.legR - pose.footR) < 1e-8);
      }
    }
  }
});

test("在 1883 模型上，双向步行和小跑的支撑鞋底不滑移，腾空只在小跑换步时出现", t => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const model = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(model, "");
  const bone = name => mesh.skeleton.getBoneByName(name);
  const saved = getLegRig();
  t.after(() => setLegRig(saved.upper, saved.lower));
  setLegRig(bone("右ひざD").position.length(), bone("右足首D").position.length());

  // 与桌宠默认 360×560 窗口和相机一致，将骨骼的屏幕坐标加上窗口平移再比较。
  mesh.computeBoundingBox();
  const size = mesh.boundingBox.getSize(new Vector3());
  const center = mesh.boundingBox.getCenter(new Vector3());
  const camera = new PerspectiveCamera(28, 360 / 560, .1, 1000);
  const distance = Math.max(.74 * size.y, .5 * size.x / camera.aspect) / Math.tan(camera.fov * Math.PI / 360);
  camera.position.set(center.x, center.y + size.y * .18, distance);
  camera.lookAt(center.x, camera.position.y + size.y * .02, 0);
  camera.updateMatrixWorld();

  const positions = mesh.geometry.attributes.position;
  const sole = [];
  for (let i = 0; i < positions.count; i++) {
    if (positions.getY(i) < .08) sole.push(i);
  }
  assert.ok(sole.length > 0);
  const spec = actionById("walk");
  const vertex = new Vector3();
  for (const brisk of [false, true]) {
    const rate = brisk ? BRISK_STEP_RATE : WALK_STEP_RATE;
    const period = 2 / rate;
    for (const direction of [-1, 1]) {
      const speed = direction * (brisk ? 145 : 34);
      const feet = [[], []];
      let peak = 0;
      for (let i = 0; i <= 100; i++) {
        const u = i / 100;
        const seconds = period * u;
        const pose = sampleActionPose(spec, seconds, 0);
        pose.facing = facingYawForDirection(direction, 1, brisk);
        pose.walk = sampleWalkMotion(seconds, 1, brisk, direction);
        applyMotionPose(mesh, pose);
        mesh.updateMatrixWorld(true);
        let low = Infinity;
        for (const index of sole) {
          vertex.fromBufferAttribute(positions, index);
          low = Math.min(low, mesh.applyBoneTransform(index, vertex).y);
        }
        peak = Math.max(peak, low);
        assert.ok(low > -.025, `鞋底穿地 ${low}`);
        const flight = brisk && Math.abs(u % .5 - .22) < .13;
        assert.ok(low < (flight ? .25 : .025), `悬空 ${low}, u=${u}`);

        // 两条腿相差半个周期，左脚的连续支撑期跨过了周期边界。
        for (const [k, side] of ["右", "左"].entries()) {
          const phase = (u + .5 * k) % 1;
          if (Math.abs(phase - .5) > (brisk ? .18 : .25)) continue;
          const foot = bone(side + "足首D").localToWorld(new Vector3(0, -.967, 0));
          feet[k].push(foot.project(camera).x * 180 + phase * period * speed);
        }
      }
      if (brisk) assert.ok(peak > .1);
      for (const track of feet) {
        assert.ok(track.length > 30);
        const drift = Math.max(...track) - Math.min(...track);
        assert.ok(drift < 2, `brisk=${brisk}, direction=${direction}, 横移 ${drift.toFixed(2)} px`);
      }
    }
  }
});
