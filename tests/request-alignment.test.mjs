import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";
import { refineHandSurface } from "../renderer/hand-surface.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
const hands = refineHandSurface(mesh);
const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());

function sample(id, phase) {
  const action = actionById(id);
  const time = previewElapsed(action, phase);
  applyMotionPose(mesh, samplePreviewPose(mesh, action, time, time, previewElapsed(action, 1)));
  mesh.updateMatrixWorld(true);
}

test("1883 求摸摸、捧手和欢呼时肘低于肩，手腕不过度侧偏，手指和掌心朝向正确", () => {
  for (const id of ["askPat", "askFish", "careJoy"]) {
    for (let t = 28; t <= 72; t += 2) {
      sample(id, t / 100);
      for (const side of ["右", "左"]) {
        const at = id + " " + side + " @" + t + "%";
        const elbow = pos(side + "ひじD"), wrist = pos(side + "手首");
        const forearm = wrist.clone().sub(elbow).normalize();
        const forward = pos(side + "手先").sub(wrist).normalize();
        // 用实际指根量掌宽方向，区分朝掌心屈腕和朝小指一侧歪腕。
        const across = pos(side + "人指１").sub(pos(side + "小指１")).projectOnPlane(forward).normalize();
        const palm = across.clone().cross(forward).multiplyScalar(side === "右" ? 1 : -1);
        assert.ok(elbow.y < pos(side + "腕D").y, at + " 耸肘");
        assert.ok(Math.abs(across.dot(forearm)) < Math.sin(16 * Math.PI / 180), at + " 手腕侧偏");
        if (id === "askPat" && side === "右") {
          assert.ok(pos("右人指先").y > pos("右中指先").y + .3, at + " 食指应单独竖起");
        } else if (id === "askFish") {
          assert.ok(palm.y > .7 && forward.z > .7, at + " 掌心应向上捧起");
        } else if (id === "careJoy") {
          assert.ok(palm.z > .8 && forward.y > .8, at + " 挥手应朝前");
        }
      }
    }
  }
});

test("捧手时蒙皮后的双手靠拢，指尖不交叉", () => {
  const { position } = mesh.geometry.attributes;
  const v = new Vector3();
  for (let t = 40; t <= 66; t++) {
    sample("askFish", t / 100);
    let left = Infinity, right = -Infinity;
    for (const i of hands) {
      mesh.applyBoneTransform(i, v.fromBufferAttribute(position, i));
      if (position.getX(i) > 0) left = Math.min(left, v.x);
      else right = Math.max(right, v.x);
    }
    assert.ok(left - right > 0 && left - right < .4, "双手间距 " + (left - right) + " @" + t + "%");
  }
});
