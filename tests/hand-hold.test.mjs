import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed, rigOf, sampleActionPose } from "../renderer/pose.mjs";
import { applyHandHold } from "../renderer/hand-hold.mjs";
import { hitTouchZone, projectTouchZones } from "../renderer/touch-zones.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
const bone = name => mesh.skeleton.getBoneByName(name);
const pos = name => bone(name).getWorldPosition(new Vector3());
const camera = new PerspectiveCamera(28, .65, .1, 1000);
camera.position.set(0, 12, 52);
camera.lookAt(0, 12.35, 0);
const rect = { width: 338, height: 520, left: 19, top: 23 };
const zones = () => projectTouchZones(mesh, camera, rect);
const hit = (z, p) => hitTouchZone(z, p.x, p.y);

function pose(id = "idle", phase = .5) {
  const spec = actionById(id);
  applyMotionPose(mesh, sampleActionPose(spec, previewElapsed(spec, phase), .3));
}

test("跟随歪头和换尺寸，头顶、刘海、发梢、脸颊与鼻尖的区域使用 CSS 像素", () => {
  pose();
  const neutral = zones();
  pose("tilt");
  const tilted = zones();
  assert.ok(Math.abs(neutral.head.x - tilted.head.x) > 20);
  for (const z of [neutral, tilted]) {
    for (const k of ["head", "hair", "nose", "cheekR", "cheekL", "handR", "handL", "body"]) {
      assert.equal(hit(z, z[k]), k);
    }
    assert.equal(hit(z, z.hair.locks.at(-1)), "hair");
    assert.equal(hitTouchZone(z, 0, 0), null);
  }
  const large = projectTouchZones(mesh, camera, { ...rect, width: 676, height: 1040 });
  assert.equal(large.nose.r, tilted.nose.r * 2);
  assert.ok(Math.abs(large.nose.x - rect.left - 2 * (tilted.nose.x - rect.left)) < 1e-6);
  mesh.rotation.y = Math.PI;
  assert.equal(zones().nose, null);
  assert.equal(projectTouchZones(null, camera, rect), null);
});

test("击掌时覆盖举起的左手和指尖，揉眼时手掌命中优先于脸颊", () => {
  pose();
  const rest = zones();
  pose("highFive");
  const raised = zones();
  assert.ok(rest.handL.y - raised.handL.y > 80);
  assert.equal(hit(raised, raised.wristL), "handL");
  const tip = pos("左中指先").project(camera);
  assert.equal(hitTouchZone(raised, rect.left + (1 + tip.x) * rect.width / 2,
    rect.top + (1 - tip.y) * rect.height / 2), "handL");
  pose("rubEyes");
  const rubbing = zones();
  assert.equal(hit(rubbing, rubbing.cheekR), "handR");
});

test("牵手只接管一侧，从小指到拇指依次收拢，松手可回到原有手势", () => {
  pose("peace");
  const rest = pos("右中指先");
  const opposite = pos("左中指先");
  assert.equal(applyHandHold(mesh, { side: "R", weight: 0 }), false);
  applyHandHold(mesh, { side: "R", weight: .001, grip: 1 });
  assert.ok(pos("右中指先").distanceTo(rest) < .02);
  assert.ok(pos("左中指先").distanceTo(opposite) < 1e-6);
  const curls = [0, .2, 1].map(grip => {
    pose();
    applyHandHold(mesh, { side: "R", weight: 1, grip });
    const flex = finger => bone("右" + finger + "２").quaternion.angleTo(new Quaternion());
    return ["小指", "人指", "親指"].map(flex);
  });
  assert.ok(curls[1][0] - curls[0][0] > .08);
  assert.ok(Math.abs(curls[1][1] - curls[0][1]) < .02);
  assert.ok(Math.abs(curls[1][2] - curls[0][2]) < .001);
  assert.ok(curls[2].every((v, i) => v > curls[1][i] + .1));
  pose("peace");
  assert.ok(pos("右中指先").distanceTo(rest) < 1e-6);
});

test("左右手边走边牵，拖向四角时保留屈肘、放松肩膀并限制折腕和前臂扭转", () => {
  for (const [side, p] of [["R", "右"], ["L", "左"]]) {
    for (const grip of [0, 1]) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      for (const phase of [0, .25, .5, .75]) {
        pose("walk", phase);
        applyHandHold(mesh, { side, weight: 1, grip, dx, dy, time: phase });
        const forearm = pos(p + "手首").sub(pos(p + "ひじD"));
        const upper = pos(p + "ひじD").sub(pos(p + "腕D"));
        const palm = pos(p + "手先").sub(pos(p + "手首"));
        assert.ok(upper.angleTo(forearm) > .45 && upper.angleTo(forearm) < 1.6);
        assert.ok(Math.abs(bone(p + "肩D").rotation.z) < .13);
        assert.ok(forearm.angleTo(palm) < .63);
        assert.ok(Math.abs(rigOf(mesh).frames[side].roll.angle) < 1.8);
        assert.ok(pos(p + "手首").distanceTo(pos("上半身")) > 3);
      }
    }
  }
});
