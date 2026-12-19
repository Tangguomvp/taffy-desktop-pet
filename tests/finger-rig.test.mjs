import test from "node:test";
import assert from "node:assert/strict";
import { Bone, Group, Quaternion, Skeleton, Vector3 } from "three";
import { applyFingers, applyWrist, measureHandFrames } from "../renderer/arm-ik.mjs";

// 手指朝 +Y，掌面朝 +Z。左右手沿 X 镜像，拇指在掌面前方。
function fixture({ ascii = false, tips = true } = {}) {
  const mesh = new Group(), bones = [];
  const make = (parent, name, x, y, z) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    bones.push(bone);
    return bone;
  };
  const digits = { index: "人", middle: "中", ring: "薬", pinky: "小", thumb: "親" };
  for (const s of [1, -1]) {
    const prefix = s > 0 ? "右" : "左";
    const elbow = make(mesh, prefix + "ひじD", 0, 0, 0);
    const parent = make(elbow, prefix + "手捩", 0, 0.7, 0);
    const wrist = make(parent, prefix + "手首", 0, 0.3, 0);
    make(wrist, prefix + "手先", 0, 0.55, 0);
    for (let i = 1; i <= 3; i++) make(elbow, prefix + "手捩" + i, 0, i / 4, 0);
    for (const [key, name] of Object.entries(digits)) {
      const thumb = key === "thumb";
      const x = { index: 0.2, middle: 0, ring: -0.18, pinky: -0.36, thumb: 0.28 }[key];
      const stem = prefix + name + "指";
      const number = i => String.fromCharCode((ascii ? 48 : 65296) + (thumb ? i : i + 1));
      let last = make(wrist, stem + number(0), x * s, thumb ? 0.18 : 0.56, thumb ? 0.1 : 0);
      for (let i = 1; i <= (tips ? 3 : 2); i++) {
        last = make(last, stem + (i === 3 ? "先" : number(i)), thumb ? 0.09 * s : 0, 0.2, 0);
      }
    }
  }
  mesh.skeleton = new Skeleton(bones);
  const frames = measureHandFrames(mesh);
  const tip = (side, key) => {
    const label = side === "R" ? "右" : "左";
    return mesh.skeleton.getBoneByName(label + digits[key] + "指先").getWorldPosition(new Vector3());
  };
  const set = (shape, fingerMotion, weight = 1) =>
    applyFingers(mesh, frames, [{ shape: { R: shape, L: shape }, fingerMotion, weight }]);
  return { mesh, frames, tip, set };
}

test("both hands curl toward the palm, with the thumb moving across the palm", () => {
  const { tip, set } = fixture();
  const thumb = tip("R", "thumb");
  set("fist");
  for (const key of ["index", "middle", "ring", "pinky", "thumb"]) {
    const r = tip("R", key), l = tip("L", key);
    assert.ok(r.z > 0.18 && l.z > 0.18, key);
    assert.ok(r.distanceTo(l.setX(-l.x)) < 1e-6, key);
  }
  assert.ok(tip("R", "thumb").x < thumb.x);
});

test("peace separates two extended fingers", () => {
  const { tip, set } = fixture();
  set("peace");
  for (const side of ["R", "L"]) {
    assert.ok(tip(side, "index").distanceTo(tip(side, "middle")) > 0.46);
    assert.ok(tip(side, "middle").y > 2);
    assert.ok(tip(side, "ring").y < 1.8);
  }
});

test("finger offsets affect only the specified digit and side, fade cleanly and never accumulate", () => {
  const { mesh, frames, tip, set } = fixture();
  set("promise");
  const left = tip("L", "pinky"), right = tip("R", "pinky"), ring = tip("L", "ring");
  set("promise", { L: { pinky: 0.7 } });
  const curl = tip("L", "pinky");
  assert.ok(curl.z > left.z + 0.15);
  assert.ok(tip("R", "pinky").distanceTo(right) < 1e-6);
  assert.ok(tip("L", "ring").distanceTo(ring) < 1e-6);
  set("promise", { L: { pinky: 0.7 } });
  assert.ok(tip("L", "pinky").distanceTo(curl) < 1e-6);
  set("promise", { L: { pinky: 0.7 } }, 0.5);
  assert.ok(tip("L", "pinky").z < curl.z && tip("L", "pinky").z > left.z);
  set("kitten", { R: { index: -0.7 } });
  assert.ok(tip("R", "index").z < tip("L", "index").z);
  applyFingers(mesh, frames, []);
  for (const side of ["R", "L"]) {
    for (const finger of Object.values(frames[side].fingers)) {
      for (const joint of finger) assert.ok(joint.bone.quaternion.angleTo(new Quaternion()) < 1e-6);
    }
  }
});

test("MMD ASCII finger names and absent tip markers still drive three joints", () => {
  const { frames, set } = fixture({ ascii: true, tips: false });
  set("fan", { R: { middle: 1e5, thumb: -100 } });
  const joints = frames.R.fingers.middle;
  assert.equal(joints.length, 3);
  for (const { bone } of joints) {
    const angle = bone.quaternion.angleTo(new Quaternion());
    assert.ok(angle > 0.1 && angle < 1.3);
  }
});

test("twist helpers share forearm rotation, cross 180 degrees smoothly and reset at rest", () => {
  const { mesh, frames } = fixture();
  const { fwd, palm } = frames.R;
  const hand = mesh.skeleton.getBoneByName("右手首");
  const helpers = [1, 2, 3].map(i => mesh.skeleton.getBoneByName("右手捩" + i));
  const aim = degrees => {
    const target = palm.clone().applyAxisAngle(fwd, degrees * Math.PI / 180);
    applyWrist(mesh, frames, [{ palm: { R: target, finger: fwd }, weight: 1 }]);
    assert.ok(palm.clone().applyQuaternion(hand.quaternion).distanceTo(target) < 1e-6);
  };
  aim(179);
  const before = helpers.map(b => b.quaternion.clone());
  const angles = before.map(q => q.angleTo(new Quaternion()));
  assert.ok(angles[0] > 0 && angles[0] < angles[1] && angles[1] < angles[2] && angles[2] < Math.PI);
  aim(181);
  helpers.forEach((b, i) => assert.ok(b.quaternion.angleTo(before[i]) < 0.04));
  applyWrist(mesh, frames, []);
  for (const bone of [...helpers, hand]) assert.ok(bone.quaternion.angleTo(new Quaternion()) < 1e-6);
});
