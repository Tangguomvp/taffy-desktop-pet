import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById, gestureMotion, GESTURE_REST } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

test("揉眼睛先困倦、松拳轻揉两次，再抬头眨眼", () => {
  const at = p => gestureMotion("rubEyes", p);
  for (const p of [0, 1]) assert.deepEqual(at(p), GESTURE_REST);
  assert.ok(at(.16).eyeClose > .5 && at(.16).eyeClose < .7);
  assert.ok(at(.18).pinkyR > at(.18).indexR + .3);
  const first = at(.397), second = at(.565);
  assert.ok(first.targetXOffset > second.targetXOffset + .05);
  for (const [p, dip] of [[.397, .48], [.565, .652]]) {
    assert.ok(at(p).targetXOffset > at(dip).targetXOffset + .15);
    assert.ok(at(p + .044).targetYOffset > at(p).targetYOffset + .025);
    assert.equal(at(p).eyeClose, 1);
  }
  assert.equal(at(.815).eyeClose, 0);
  assert.ok(at(.878).eyeClose > .85 && at(.878).headX < 0);
  assert.equal(at(.96).eyeClose, 0);
});

test("揉眼睛右肘低于肩，屈腕平缓，闭眼时指节停在眼睛前方", () => {
  const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const data = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  const mesh = builder.build(data, "");
  const pos = name => mesh.skeleton.getBoneByName("右" + name).getWorldPosition(new Vector3());
  const action = actionById("rubEyes"), span = previewElapsed(action, 1);
  // 眼球骨的轴心位于头内。用实际蒙皮后的眼睛表面中心测量接触区域。
  const { start, count } = mesh.geometry.groups[data.materials.findIndex(m => m.name === "Eye")];
  const { index, attributes: { position } } = mesh.geometry;
  const eye = [...new Set(index.array.slice(start, start + count))].filter(i => position.getX(i) < 0);
  const blink = mesh.morphTargetDictionary["まばたき"];
  const point = new Vector3();
  for (let i = 0; i <= 100; i++) {
    const t = span * i / 100;
    applyMotionPose(mesh, samplePreviewPose(mesh, action, t, t, span));
    mesh.updateMatrixWorld(true);
    const elbow = pos("ひじD"), wrist = pos("手首");
    assert.ok(elbow.y < pos("腕D").y - .1, "抬肘过高 @" + i);
    assert.ok(wrist.clone().sub(elbow).angleTo(pos("中指１").sub(wrist)) < .46, "折腕 @" + i);
    if (i < 32 || i > 66) continue;
    assert.equal(mesh.morphTargetInfluences[blink], 1);
    const center = new Vector3();
    for (const j of eye) center.add(mesh.applyBoneTransform(j, point.fromBufferAttribute(position, j)));
    const delta = pos("人指２").sub(center.divideScalar(eye.length));
    assert.ok(Math.hypot(delta.x, delta.y) < .37, "指节偏离眼下 @" + i);
    assert.ok(delta.z > .27 && delta.z < .57, "指节离脸过近或过远 @" + i);
  }
});
