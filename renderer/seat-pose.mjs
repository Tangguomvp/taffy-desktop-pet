import * as THREE from "three";
import { solveArmIK } from "./arm-ik.mjs";
import { rigOf } from "./pose.mjs";

const rigs = new WeakMap();

function stool() {
  const group = new THREE.Group();
  group.name = "taskbarSeat";
  const wood = new THREE.MeshLambertMaterial({ color: 0xaa5060 });
  const trim = new THREE.MeshLambertMaterial({ color: 0xffbd73 });
  const blush = new THREE.MeshLambertMaterial({ color: 0xd4778d });
  function add(geometry, material, x, y, z) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    group.add(part);
    return part;
  }
  const leg = new THREE.CylinderGeometry(.29, .18, 1.62, 12);
  const foot = new THREE.SphereGeometry(.23, 12, 8);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const post = add(leg, wood, x * 1.72, 1, z * .87);
      post.rotation.set(-z * .06, 0, x * .13);
      add(foot, trim, x * 1.81, .26, z * .93);
    }
  }
  add(new THREE.CylinderGeometry(2.61, 2.48, .29, 36), wood, 0, 1.69, 0).scale.z = .61;
  add(new THREE.CylinderGeometry(2.64, 2.64, .12, 36), trim, 0, 1.86, 0).scale.z = .61;
  const profile = [[2.52,1.89], [2.69,1.98], [2.76,2.12], [2.79,2.38], [2.78,3.38],
    [2.74,3.92], [2.68,4.17], [2.48,4.4], [2.27,4.56], [1.72,4.66], [0,4.7]];
  const cushion = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 36);
  add(cushion, blush, 0, 0, 0).scale.z = .61;
  const paw = new THREE.Group();
  paw.position.set(-1.94, 2.58, 1.23);
  paw.rotation.y = -.53;
  group.add(paw);
  const cream = new THREE.MeshLambertMaterial({ color: 0xffe9bd });
  const pad = new THREE.SphereGeometry(1, 12, 8);
  for (const [x, y, r] of [[0,-.09,.275], [-.285,.12,.1], [0,.27,.12], [.285,.12,.1]]) {
    const toe = new THREE.Mesh(pad, cream);
    toe.position.set(x, y, 0);
    toe.rotation.z = -x * 2;
    toe.scale.set(r, r > .14 ? .2 : r * 1.32, .08);
    paw.add(toe);
  }
  return group;
}

function hasLongSkirt(mesh) {
  // 替换裙装的 PMX 仍保留原裙顶点和骨架，只有实际绘制的三角形能区分裙长。
  const hem = mesh.skeleton.bones.findIndex(b => b.name === "Q_3_0");
  const skin = mesh.geometry?.attributes?.skinIndex;
  const indices = mesh.geometry?.index?.array;
  return skin && indices && hem >= 0 && indices.some(i => skin.getX(i) === hem);
}

function restOnLap(mesh, rig, side, sign) {
  const hand = solveArmIK(side,
    new THREE.Vector3(sign * 1.22, 8.04, 2.13),
    new THREE.Vector3(sign * .69, -.95, .1));
  // 手掌朝下时把旋转分摊到前臂三节蒙皮骨，手腕只轻轻下压。
  // 保留上一层呼吸带来的各指弯曲差异，不反复写死指节角度。
  const roll = rig.frames?.[side]?.roll;
  const wrist = mesh.skeleton.getBoneByName((side === "R" ? "右" : "左") + "手首");
  const rolls = roll && wrist ? [...roll.bones, wrist].map((bone, i) => {
    const rotation = new THREE.Quaternion().setFromAxisAngle(roll.axis, sign * 1.13 * (i + 1) / 4);
    if (bone === wrist) {
      const bend = new THREE.Euler(.07, sign * .07, sign * .12);
      rotation.multiply(new THREE.Quaternion().setFromEuler(bend));
    }
    return { bone, rotation };
  }) : [];
  return {
    ...rig[side], sign, rolls,
    armQ: new THREE.Quaternion().setFromEuler(hand.upperEuler),
    elbowQ: new THREE.Quaternion().setFromEuler(hand.elbowEuler),
  };
}

function createRig(mesh) {
  const rig = rigOf(mesh);
  const { center, upper, head, R, L } = rig;
  if (!center || !R.leg || !R.knee || !R.ankle || !L.leg || !L.knee || !L.ankle) return null;
  const sides = [restOnLap(mesh, rig, "R", -1), restOnLap(mesh, rig, "L", 1)];
  // 裙腰先搭上膝头，后两节落向小腿。长裙在凳面堆叠，短裙多留出屈膝空间。
  const skirt = [];
  const long = hasLongSkirt(mesh);
  const drape = long ? [-1.07, .46, .41] : [-1.04, .54, .74];
  for (let i = 0; i < 24; i++) {
    const front = Math.cos(i * Math.PI / 12);
    const lift = THREE.MathUtils.smoothstep(front, -.12, .82);
    const fold = long ? [0, 0, .43 - lift * .06] : [0, -.4 * lift, -.36 * lift];
    for (let j = 0; j < 3; j++) {
      const bone = mesh.skeleton.getBoneByName("Q_" + j + "_" + i);
      if (bone) skirt.push({ bone, x: drape[j] * lift, fold: fold[j] });
    }
  }
  const seat = stool();
  mesh.add(seat);
  return { center, upper, head, sides, skirt, seat };
}

// 在本帧的 applyMotionPose 和裙摆次级运动之后混入。坐下与起身共用同一条曲线。
export function applySeatPose(mesh, { weight = 0, time = 0, swing = "gentle" } = {}) {
  if (!mesh?.skeleton) return;
  const w = THREE.MathUtils.clamp(Number(weight) || 0, 0, 1);
  if (w && !rigs.has(mesh)) rigs.set(mesh, createRig(mesh));
  const rig = rigs.get(mesh);
  if (!rig) return;
  const { center, upper, head, sides, skirt, seat } = rig;
  if (!w && !seat.visible) return;
  seat.visible = w > 0;
  for (const { bone, x, fold } of skirt) {
    bone.rotation.set(x * w, 0, 0);
    bone.scale.y = 1 - fold * w;
  }
  if (w) {
    seat.scale.setScalar(w);
    seat.position.z = -1.9 - .5 * (1 - w);
    mesh.rotation.y += .4 * w;
    center.position.y -= .81 * w * w;
    center.position.z -= 1.26 * w;
    if (upper) {
      upper.rotation.x += (.07 + .15 * (1 - w)) * w;
      upper.rotation.y -= .11 * w;
    }
    if (head) {
      head.rotation.y -= .15 * w;
      head.rotation.x -= .08 * w;
      head.rotation.z += (.05 + .025 * Math.sin(time * 1.17)) * w;
    }
    const lively = swing === "lively";
    // 晃几下再收力。脚尖比小腿稍晚半拍，避免两边像钟摆一样死板。
    const amplitude = swing === "still" ? 0 : lively ? .3 : .15;
    const wave = amplitude * (.68 + .32 * Math.cos(time * .91 - .43));
    const phase = time * (lively ? 4.25 : 3.15) + .28 * Math.sin(time * .83);
    for (const s of sides) {
      const motion = s.sign * wave * Math.sin(phase);
      const toe = s.sign * wave * Math.sin(phase - .42);
      s.leg.rotation.x = THREE.MathUtils.lerp(s.leg.rotation.x, -1.48, w);
      s.leg.rotation.z = THREE.MathUtils.lerp(s.leg.rotation.z, s.sign * .005, w);
      s.knee.rotation.x = THREE.MathUtils.lerp(s.knee.rotation.x, 1.44 + motion, w);
      s.ankle.rotation.x = THREE.MathUtils.lerp(s.ankle.rotation.x, .14 + toe * .18, w);
      s.ankle.rotation.z = THREE.MathUtils.lerp(s.ankle.rotation.z, -s.sign * .065, w);
      if (s.shoulder) s.shoulder.rotation.z = THREE.MathUtils.lerp(s.shoulder.rotation.z, -s.sign * .025, w);
      s.arm?.quaternion.slerp(s.armQ, w);
      s.elbow?.quaternion.slerp(s.elbowQ, w);
      for (const { bone, rotation } of s.rolls) bone.quaternion.slerp(rotation, w);
    }
  }
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
}
