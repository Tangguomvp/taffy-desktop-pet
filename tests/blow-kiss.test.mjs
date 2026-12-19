
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { GESTURE_REST, actionById, gestureMotion } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

test("飞吻先贴唇再递出手掌，逐指舒展，眨眼后从脸侧收回", () => {
  const at = p => gestureMotion("blowKiss", p);
  assert.deepEqual(at(0), GESTURE_REST);
  assert.deepEqual(at(1), GESTURE_REST);
  assert.equal(at(.33).kissPout, 1);
  assert.equal(at(.33).wink, 0);
  assert.ok(at(.448).indexR < at(.448).pinkyR);
  const sent = at(actionById("blowKiss").phase);
  assert.ok(sent.turn === 1 && sent.wink === 1 && !sent.kissPout);
  assert.ok(sent.headZ < -.15 && sent.targetZOffset > .6);
  assert.ok(at(.76).targetXOffset < -.55 && at(.76).targetYOffset < -.37);
  assert.equal(at(.76).wink, 0);
});

test("飞吻时指尖在唇前，掌心从面向嘴唇转到向上，肩肘和手腕有余量", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(pmx, "");
  const bone = name => mesh.skeleton.getBoneByName(name);
  const pos = part => bone("右" + part).getWorldPosition(new Vector3());
  const action = actionById("blowKiss");
  const span = previewElapsed(action, 1);
  const down = new Vector3(0, -1, 0);
  const head = bone("頭");
  mesh.updateMatrixWorld(true);
  const rest = head.matrixWorld.clone();
  let before, last;
  for (let i = 0; i <= 200; i++) {
    const t = i * span / 200;
    applyMotionPose(mesh, samplePreviewPose(mesh, action, t, t, span));
    mesh.updateMatrixWorld(true);
    const wrist = pos("手首"), elbow = pos("ひじD");
    assert.ok(elbow.clone().sub(pos("腕D")).angleTo(down) < 1.46, "肘抬得过高 @" + i);
    assert.ok(pos("中指１").sub(wrist).angleTo(wrist.clone().sub(elbow)) < .48, "折腕 @" + i);
    const current = bone("右手首").quaternion;
    if (last) assert.ok(last.angleTo(current) < .15, "翻腕 @" + i);
    last = current.clone();
    if (i !== 66 && i !== 120) continue;
    const palm = pos("人指１").sub(pos("小指１")).cross(pos("手先").sub(wrist)).normalize();
    const tips = pos("人指先").lerp(pos("中指先"), .5);
    if (i === 66) {
      before = tips.clone();
      // 还原到头骨的静息坐标，避免把点头、呼吸算进指尖到嘴唇的偏差。
      const lip = head.worldToLocal(tips).applyMatrix4(rest);
      assert.ok(Math.abs(lip.x) < .24 && Math.abs(lip.y - 11.51) < .24);
      assert.ok(lip.z > 2.03 && lip.z < 2.67 && palm.z < -.77);
    } else {
      assert.ok(tips.z > before.z + 1.35 && palm.y > .6);
    }
  }
});
