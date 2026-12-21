import { Vector3 } from "three";

// 只缓存骨骼引用，不缓存坐标。换装后每套模型的骨骼和发丝链互相独立。
const rigs = new WeakMap();
function touchRig(mesh) {
  if (rigs.has(mesh)) return rigs.get(mesh);
  const bone = (...names) => names.map(name => mesh.skeleton.getBoneByName(name)).find(Boolean);
  const hand = prefix => ({
    wrist: bone(prefix + "手首D", prefix + "手首"),
    knuckle: bone(prefix + "中指１", prefix + "中指1", prefix + "手先"),
    tip: bone(prefix + "中指先", prefix + "中指３"),
  });
  const rig = {
    head: bone("頭", "头", "Head"), torso: bone("上半身", "上半身2"),
    R: hand("右"), L: hand("左"),
    locks: ["", "M-"].flatMap(prefix => [1, 3, 5].map(i => bone(prefix + "Hair_" + i + "_14")))
      .concat([2, 9].flatMap(i => [1, 2, 3].map(j => bone("HairD_" + j + "_" + i))))
      .filter(Boolean),
  };
  rigs.set(mesh, rig);
  return rig;
}

// 所有坐标和半径都是视口 CSS 像素，可直接和 clientX、clientY 比较。
export function projectTouchZones(mesh, camera, rect) {
  if (!mesh?.skeleton || !camera || !(rect?.width > 0 && rect.height > 0)) return null;
  const rig = touchRig(mesh);
  camera.updateWorldMatrix(true, false);
  const originX = (rect.left ?? rect.x ?? 0) + rect.width / 2;
  const originY = (rect.top ?? rect.y ?? 0) + rect.height / 2;
  const scale = mesh.getWorldScale(new Vector3()).y * rect.height / 2 * camera.projectionMatrix.elements[5];
  const project = (v, radius) => {
    v.applyMatrix4(camera.matrixWorldInverse);
    const r = scale * radius / (camera.isPerspectiveCamera ? -v.z : 1);
    v.applyMatrix4(camera.projectionMatrix);
    if (!(v.z >= -1 && v.z <= 1)) return null;
    return { x: originX + v.x * rect.width / 2, y: originY - v.y * rect.height / 2, r };
  };
  const point = (bone, r, x = 0, y = 0, z = 0) =>
    bone ? project(bone.localToWorld(new Vector3(x, y, z)), r) : null;
  const head = rig.head;
  // 1883 脸部没有独立鼻骨。按模型面部表面相对頭骨的位置标定，跟随歪头、低头和转身。
  const zones = {
    head: point(head, 1.88, 0, 4.44, 1.07),
    hair: point(head, 1.12, 0, 2.8, 2.42),
    body: point(rig.torso, 2.35, 0, -.55, .7),
    nose: null, cheekR: null, cheekL: null,
  };
  if (head) {
    const front = new Vector3(0, 0, 1).transformDirection(head.matrixWorld)
      .transformDirection(camera.matrixWorldInverse);
    if (front.z > .14) zones.nose = point(head, .46, 0, .99, 1.99);
    for (const side of ["R", "L"]) {
      const sign = side === "R" ? -1 : 1;
      if (front.z - sign * .65 * front.x > .15) {
        zones["cheek" + side] = point(head, .76, sign * 1.18, .82, 1.54);
      }
    }
    if (zones.hair) {
      zones.hair.locks = [
        point(head, .94, -1.35, 3.01, 1.78), point(head, .94, 1.35, 3.01, 1.78),
        ...rig.locks.map(b => point(b, .81)),
      ].filter(Boolean);
    }
  }
  for (const side of ["R", "L"]) {
    const { wrist, knuckle, tip } = rig[side];
    zones["wrist" + side] = point(wrist, .43);
    // 指根不会随屈指钻进掌心，击掌时再向伸展的指尖留出余量。
    const hand = point(knuckle || wrist, .76);
    const end = point(tip, 0);
    if (hand && end) hand.r = Math.max(hand.r, Math.hypot(end.x - hand.x, end.y - hand.y) + hand.r * .26);
    zones["hand" + side] = hand;
  }
  return zones;
}

export function hitTouchZone(zones, clientX, clientY, scale = 1) {
  if (!zones || !(scale > 0)) return null;
  const distance = p => p ? Math.hypot(clientX - p.x, clientY - p.y) / p.r : Infinity;
  // 抬手或捂脸时优先落在掌心，两手靠近时选距指根最近的一侧。
  const r = distance(zones.handR), l = distance(zones.handL);
  if (Math.min(r, l) <= scale) return r < l ? "handR" : "handL";
  for (const name of ["nose", "cheekR", "cheekL"]) {
    if (distance(zones[name]) <= scale) return name;
  }
  if (distance(zones.hair) <= scale || zones.hair?.locks?.some(p => distance(p) <= scale)) return "hair";
  if (distance(zones.head) <= scale) return "head";
  if (distance(zones.body) <= scale) return "body";
  return null;
}
