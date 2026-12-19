// 手臂 2 段 IK。三处渲染（桌宠、动作预览 studio、批量预览页）共用，
// 这样手势目标点和解算结果只有一份实现。
import * as THREE from "three";
import { GESTURE_TARGETS, GESTURES } from "./actions.mjs";
import { HEART_HANDS } from "./heart-gestures.mjs";

// MMDLoader 读入后 +Z 朝前。这里使用转换后的腕D → ひじD → 手首坐标。
export const ARM_IK = {
  R: {
    shoulder: new THREE.Vector3(-1.45987, 9.60841, .12106),
    upperDir: new THREE.Vector3(-1.49982, -1.17573, -.08026).normalize(),
    foreDir: new THREE.Vector3(-1.36835, -1.06808, .01224).normalize(),
    upperLen: 1.90742,
    foreLen: 1.7359,
    elbowDir: new THREE.Vector3(-.67, -1, .12),
  },
  L: {
    shoulder: new THREE.Vector3(1.45987, 9.60841, .12106),
    upperDir: new THREE.Vector3(1.49982, -1.17573, -.08026).normalize(),
    foreDir: new THREE.Vector3(1.36835, -1.06808, .02655).normalize(),
    upperLen: 1.90742,
    foreLen: 1.73606,
    elbowDir: new THREE.Vector3(.67, -1, .12),
  },
};

// 2 段骨骼 IK：把手腕送到目标点，返回上臂/手肘欧拉角。
// 可按动作指定肘向，改变弯曲平面以避开衣物，不动手腕目标。
export function solveArmIK(side, targetVec, elbowDir = ARM_IK[side].elbowDir) {
  const arm = ARM_IK[side];
  const dvec = targetVec.clone().sub(arm.shoulder);
  let d = dvec.length();
  d = Math.max(Math.min(d, arm.upperLen + arm.foreLen - 0.001), Math.abs(arm.upperLen - arm.foreLen) + 0.001);
  const a = (arm.upperLen * arm.upperLen - arm.foreLen * arm.foreLen + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, arm.upperLen * arm.upperLen - a * a));
  const mid = arm.shoulder.clone().add(dvec.clone().normalize().multiplyScalar(a));
  let perp = new THREE.Vector3().crossVectors(dvec, elbowDir).normalize();
  perp = new THREE.Vector3().crossVectors(perp, dvec).normalize();
  if (perp.dot(elbowDir) < 0) perp.multiplyScalar(-1);
  const elbowPos = mid.clone().add(perp.multiplyScalar(h));

  const qu = new THREE.Quaternion().setFromUnitVectors(
    arm.upperDir,
    elbowPos.clone().sub(arm.shoulder).normalize()
  );
  const upperEuler = new THREE.Euler().setFromQuaternion(qu, "XYZ");

  // 前臂方向：腕部朝向要用它当"手指默认指向"
  const forearmDir = targetVec.clone().sub(elbowPos).normalize();
  const foreTargetLocal = forearmDir.clone().applyQuaternion(qu.clone().invert());
  const qe = new THREE.Quaternion().setFromUnitVectors(arm.foreDir, foreTargetLocal);
  const elbowEuler = new THREE.Euler().setFromQuaternion(qe, "XYZ");

  return { upperEuler, elbowEuler, elbowPos: elbowPos.clone(), forearmDir };
}

// 基准手位 + 曲线偏移 → 左右手目标点（模型空间）；没给的一侧返回 null
export function handTargets(base, offsets) {
  const pose = offsets || {};
  const sides = base || {};
  const out = { R: null, L: null };
  if (sides.R) {
    out.R = new THREE.Vector3(
      sides.R.x + (pose.targetXOffset || 0),
      sides.R.y + (pose.targetYOffset || 0),
      sides.R.z + (pose.targetZOffset || 0)
    );
  }
  if (sides.L) {
    out.L = new THREE.Vector3(
      sides.L.x + (pose.targetXOffsetL || 0),
      sides.L.y + (pose.targetYOffsetL || 0),
      sides.L.z + (pose.targetZOffsetL || 0)
    );
  }
  return out;
}

function solveTargets(targets, spec) {
  const solved = { R: null, L: null };
  for (const side of ["R", "L"]) {
    if (!targets[side]) continue;
    const result = solveArmIK(side, targets[side], spec?.["elbowDir" + side]);
    solved[side] = {
      upper: result.upperEuler,
      elbow: result.elbowEuler,
      forearmDir: result.forearmDir,
      elbowPos: result.elbowPos,
    };
  }
  return solved;
}

export function gestureTargets(name, motion) {
  return handTargets(GESTURE_TARGETS[name], motion);
}

// 解算整个手势：{ R: {upper, elbow} | null, L: ... }
export function resolveGesture(name, motion) {
  if (!GESTURES[name]) return { R: null, L: null };
  return solveTargets(gestureTargets(name, motion), GESTURE_TARGETS[name]);
}

// 身体类动作（跳/舞）用的手位解算
export function resolveHands(baseSides, offsets) {
  return solveTargets(handTargets(baseSides, offsets), baseSides);
}

// ---------------------------------------------------------------------------
// 手部朝向（腕部）
//
// 背景：位置 IK 只决定"手停在哪"，手掌朝哪完全由前臂带——所以拍手时两只手掌
// 不会相对，比心时指尖对不上。这里补一层：给定"手指朝哪、掌心朝哪"，
// 解出手首骨的局部四元数。
//
// 前提（tools/probe-wrist.js 实测过这个模型）：所有骨的静止局部四元数都是
// 单位四元数，所以**模型空间的旋转可以直接当局部旋转**——这也是上面 solveArmIK
// 敢把 setFromUnitVectors 的欧拉角直接赋给骨骼的原因。但父骨（右/左手捩）
// 在当前姿态下的实际朝向必须运行时读，conj(parentModel) * world 才是局部值。
// ---------------------------------------------------------------------------

// 从三根骨的静止位置算手部基准（模型空间）：
//   fwd  = 手首 → 手先（手指指向）
//   palm = 掌心法线（指离掌心的方向）
//
// palm 用 拇指 × 手指 得到，但**左右手必须反号**：MMD 模型的左右手是 X 轴镜像
// （实测两只手的拇指都落在 +Z 侧），而叉乘在镜像变换下带一个 det=-1 的负号，
// 所以同一道公式对左手给出的是"手背"法线。人手本身是手性的，这个符号没法
// 靠位置自动推出来，只能按侧给。
export function handFrame(handPos, tipPos, thumbPos, side) {
  const fwd = tipPos.clone().sub(handPos);
  const thumb = thumbPos.clone().sub(handPos);
  if (fwd.lengthSq() < 1e-8 || thumb.lengthSq() < 1e-8) return null;
  fwd.normalize();
  thumb.normalize();
  const palm = new THREE.Vector3().crossVectors(thumb, fwd);
  if (palm.lengthSq() < 1e-8) return null; // 拇指和手指共线，构不成基
  palm.normalize();
  if (side === "L") palm.multiplyScalar(-1);
  return { fwd, palm };
}

// aim: { finger?: {x,y,z}, palm: {x,y,z} }（模型空间）。palm 必填，finger 缺省 = 保持静止手指方向。
// parentModelQuat: 父骨在当前姿态下相对**模型**的旋转（不是世界旋转，要扣掉模型自身朝向）。
export function solveWrist(rest, aim, parentModelQuat) {
  if (!rest || !aim || !aim.palm) return null;
  const f = aim.finger
    ? new THREE.Vector3(aim.finger.x, aim.finger.y, aim.finger.z)
    : rest.fwd.clone();
  if (f.lengthSq() < 1e-8) return null;
  f.normalize();

  // 掌心方向正交化到与手指垂直的平面上
  const p = new THREE.Vector3(aim.palm.x, aim.palm.y, aim.palm.z);
  p.sub(f.clone().multiplyScalar(p.dot(f)));
  if (p.lengthSq() < 1e-8) return null; // 掌心与手指几乎平行，转多少度都没意义
  p.normalize();

  // 1) 先把静止的手指方向转到目标手指方向
  const q1 = new THREE.Quaternion().setFromUnitVectors(rest.fwd, f);
  // 2) 再绕目标手指方向滚，把掌心转到目标掌心方向
  const current = rest.palm.clone().applyQuaternion(q1);
  current.sub(f.clone().multiplyScalar(current.dot(f)));
  if (current.lengthSq() < 1e-8) return null;
  current.normalize();
  const angle = Math.atan2(
    new THREE.Vector3().crossVectors(current, p).dot(f),
    current.dot(p)
  );
  const q2 = new THREE.Quaternion().setFromAxisAngle(f, angle);
  const world = q2.multiply(q1);
  if (!parentModelQuat) return world;
  return parentModelQuat.clone().invert().multiply(world);
}

// 从一个动作声明里取出左右手的掌心朝向。
// palm 对两只手都生效；要不对称就用 palmR / palmL 单独覆盖（拍手就是左右相反）。
// 返回 { R, L, finger } 或 null（null = 这个动作不做腕部控制）。
export function palmOf(spec) {
  if (!spec) return null;
  const both = spec.palm || null;
  const R = spec.palmR || both;
  const L = spec.palmL || both;
  if (!R && !L) return null;
  return { R, L, finger: spec.finger || null, fingerR: spec.fingerR, fingerL: spec.fingerL };
}

// 某个手势声明的掌心朝向（没有就返回 null）
export function gesturePalm(name) {
  return palmOf(GESTURE_TARGETS[name]);
}

// --- 手部基准的量测与套用（桌宠与动作预览共用） -----------------------------

// --- 骨架自检 -----------------------------------------------------------------
//
// 腕部朝向、手指形状、手指 IK 全靠"按名字找骨"。换装或导入官方模型时，只要名字
// 对不上，这些功能会**静默失效**（不报错，只是手不动）——这是整套里唯一坏得很安静
// 的地方，所以这里把"需要哪些骨"写成数据，绑定模型时对一遍。

const W = (name) => [name, name.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))];

export const HAND_RIG_REQUIRED = {
  // 腕部朝向：手首 + 手先（手指方向）+ 拇指根（掌心法线）
  wrist: [
    ["手首D", "手首"],
    ["手先", "中指先", "中指３"],
    ["親指１", "親指０", "親指1"],
  ],
  // 手指形状 / 手指 IK：五指各三节
  fingers: {
    index: [W("人指１"), W("人指２"), W("人指３")],
    middle: [W("中指１"), W("中指２"), W("中指３")],
    ring: [W("薬指１"), W("薬指２"), W("薬指３")],
    pinky: [W("小指１"), W("小指２"), W("小指３")],
    thumb: [W("親指０"), W("親指１"), W("親指２")],
  },
};

// 单侧手部骨架自检。existingNames 是模型现有的骨名数组。
export function handRigReport(existingNames, side = "R") {
  const names = new Set(existingNames || []);
  const p = side === "R" ? "右" : "左";
  const missingWrist = HAND_RIG_REQUIRED.wrist
    .filter((alts) => !alts.some((n) => names.has(p + n)))
    .map((alts) => p + alts[0]);
  const missingFingers = {};
  for (const [finger, joints] of Object.entries(HAND_RIG_REQUIRED.fingers)) {
    const miss = joints
      .filter((alts) => !alts.some((n) => names.has(p + n)))
      .map((alts) => p + alts[0]);
    if (miss.length) missingFingers[finger] = miss;
  }
  return {
    side,
    wrist: { ok: missingWrist.length === 0, missing: missingWrist },
    fingers: { ok: Object.keys(missingFingers).length === 0, missing: missingFingers },
  };
}

// 核心骨架：`pet.js` 每帧都在按名字找这些骨，找不到就那一整条通道不生效。
// alts 必须和 pet.js 里实际的查找写法一致（腕/ひじ只认 D 骨，腿有别名兜底）。
export const CORE_RIG_REQUIRED = [
  { key: "头", alts: ["頭", "头", "Head"], critical: true },
  { key: "上半身", alts: ["上半身"], critical: true },
  { key: "センター", alts: ["センター", "センター2"], critical: true },
  { key: "右腕", alts: ["右腕D"], critical: true },
  { key: "左腕", alts: ["左腕D"], critical: true },
  { key: "右ひじ", alts: ["右ひじD"], critical: true },
  { key: "左ひじ", alts: ["左ひじD"], critical: true },
  { key: "右足", alts: ["右足D", "右足", "右腿", "RightLeg"], critical: true },
  { key: "左足", alts: ["左足D", "左足", "左腿", "LeftLeg"], critical: true },
  { key: "右ひざ", alts: ["右ひざD", "右ひざ", "右膝", "RightKnee"], critical: true },
  { key: "左ひざ", alts: ["左ひざD", "左ひざ", "左膝", "LeftKnee"], critical: true },
  // 次要：缺了效果打折（脖子不跟着动、髋部不发力、脚踝不滚），但动作不会散
  { key: "首", alts: ["首"], critical: false },
  { key: "下半身", alts: ["下半身"], critical: false },
  { key: "右肩", alts: ["右肩D"], critical: false },
  { key: "左肩", alts: ["左肩D"], critical: false },
  { key: "右足首", alts: ["右足首D", "右足首", "右脚踝", "RightAnkle"], critical: false },
  { key: "左足首", alts: ["左足首D", "左足首", "左脚踝", "LeftAnkle"], critical: false },
];

export function coreRigReport(existingNames) {
  const names = new Set(existingNames || []);
  const missingCritical = [];
  const missingOptional = [];
  for (const req of CORE_RIG_REQUIRED) {
    if (req.alts.some((n) => names.has(n))) continue;
    const text = req.key + "（" + req.alts[0] + "）";
    (req.critical ? missingCritical : missingOptional).push(text);
  }
  return { ok: missingCritical.length === 0, missingCritical, missingOptional };
}

// 两侧一起检，并把结论整理成一句能直接打日志的话。
export function checkHandRig(existingNames) {
  const sides = { R: handRigReport(existingNames, "R"), L: handRigReport(existingNames, "L") };
  const problems = [];
  for (const side of ["R", "L"]) {
    const report = sides[side];
    if (!report.wrist.ok) {
      problems.push(side + " 腕部朝向失效（缺 " + report.wrist.missing.join("/") + "）");
    }
    const fingers = Object.entries(report.fingers.missing);
    if (fingers.length) {
      const detail = fingers.map(([finger, miss]) => finger + ":" + miss.join("/")).join(" ");
      problems.push(side + " 手指功能失效（缺 " + detail + "）");
    }
  }
  return { ok: problems.length === 0, sides, problems };
}

// 完整自检：核心骨 + 手部骨。
// ok 只看"核心骨缺失"和"手部失效"——次要骨缺失记成 warnings，不影响可用性。
export function checkRig(existingNames) {
  const core = coreRigReport(existingNames);
  const hand = checkHandRig(existingNames);
  const problems = [
    ...core.missingCritical.map((k) => "核心骨缺失：" + k),
    ...hand.problems,
  ];
  const warnings = core.missingOptional.map((k) => "次要骨缺失：" + k);
  return { ok: problems.length === 0, core, hand, problems, warnings };
}

function armBone(mesh, names) {
  const bones = mesh && mesh.skeleton && mesh.skeleton.bones;
  if (!bones) return null;
  for (const name of names) {
    const found = bones.find((b) => b.name === name);
    if (found) return found;
  }
  return null;
}

function handBoneOf(mesh, side) {
  const p = side === "R" ? "右" : "左";
  return armBone(mesh, [p + "手首D", p + "手首"]);
}

// 1883 的前臂皮肤绑在手捩1/2/3 上。这些骨与手首的父骨并列，转动它们
// 只影响前臂蒙皮，不会重复旋转手掌。其他层级的 PMX 不启用此修正。
function forearmRoll(mesh, prefix, hand, modelPos) {
  const elbow = hand.parent?.parent;
  if (hand.parent?.name !== prefix + "手捩" || elbow?.name !== prefix + "ひじD") return null;
  const bones = [1, 2, 3].map(i => armBone(mesh, [prefix + "手捩" + i]));
  if (bones.some(bone => bone?.parent !== elbow)) return null;
  const axis = modelPos(hand).sub(modelPos(elbow));
  if (axis.lengthSq() < 1e-8) return null;
  return { bones, axis: axis.normalize(), angle: 0 };
}

function applyForearmRoll(roll, q) {
  if (!roll) return;
  const { axis, bones } = roll;
  // 从局部四元数中仅提取沿前臂的扭转分量，不将屈腕传到前臂。
  const v = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  let angle = 2 * Math.atan2(v, q.w);
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  // 穿过半圈时沿上一帧的方向继续，避免同一个掌面姿态令前臂瞬间反拧。
  if (Math.abs(angle) > Math.PI * 0.9 && Math.abs(angle - roll.angle) > Math.PI) {
    angle -= Math.sign(angle) * 2 * Math.PI;
  }
  roll.angle = angle;
  for (let i = 0; i < bones.length; i++) {
    bones[i].quaternion.setFromAxisAngle(axis, angle * (i + 1) / 4);
  }
}

// 五指各三节（拇指从 ０ 开始），加上每根手指的指尖骨
const FINGER_BONES = {
  index: ["人指１", "人指２", "人指３"],
  middle: ["中指１", "中指２", "中指３"],
  ring: ["薬指１", "薬指２", "薬指３"],
  pinky: ["小指１", "小指２", "小指３"],
  thumb: ["親指０", "親指１", "親指２"],
};
const FINGER_TIPS = {
  index: "人指先",
  middle: "中指先",
  ring: "薬指先",
  pinky: "小指先",
  thumb: "親指先",
};

// 用食指到小指的指根确定掌面。拇指根在手掌前方，用它直接作弯曲基准
// 会让四指斜着收拢。保留原腕部坐标系，手腕目标和既有手位无需跟着移动。
function measureFingers(mesh, prefix, frame, modelPos, handPos) {
  const out = {};
  const find = n => armBone(mesh, W(n).map(name => prefix + name));
  const index = find("人指１"), pinky = find("小指１");
  const palm = frame.palm.clone();
  if (index && pinky) {
    const normal = modelPos(index).sub(modelPos(pinky)).cross(frame.fwd).normalize();
    if (normal.dot(palm) < 0) normal.negate();
    if (normal.dot(palm) > 0.5) palm.copy(normal);
  }
  const radial = frame.fwd.clone().cross(palm);
  // 手掌平面取自两侧指根。旧的拇指基准保留给按接触点精调的比心和捏合。
  frame.surfacePalm = palm;
  if (prefix === "左") radial.negate();
  // 正角向拇指侧张开。镜像变换下旋转轴是伪向量，用叉乘自动处理左右手。
  frame.spreadAxis = frame.fwd.clone().cross(radial).normalize();
  for (const key of Object.keys(FINGER_BONES)) {
    const bones = FINGER_BONES[key].map(find);
    const missing = bones.indexOf(null);
    if (missing >= 0) bones.length = missing;
    if (bones.length < 2) continue;
    const tipBone = bones.length === 3 && find(FINGER_TIPS[key]);
    const points = bones.map(modelPos);
    if (tipBone) points.push(modelPos(tipBone));
    const joints = [];
    for (let i = 0; i < bones.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (!a) break;
      // 有些 PMX 不带末端标记骨，最后一节沿上一节延伸。
      const dir = b ? b.clone().sub(a) : a.clone().sub(points[i - 1]).multiplyScalar(0.75);
      if (dir.lengthSq() < 1e-10) break;
      // (指向 × 掌心) × 指向 指向掌面。拇指从掌侧对掌，末节再向小指收。
      const toward = key === "thumb"
        ? palm.clone().multiplyScalar([2, 0.65, 0.16][i]).addScaledVector(radial, -1)
        : palm;
      const axis = new THREE.Vector3().crossVectors(dir, toward);
      if (axis.lengthSq() < 1e-10) break;
      joints.push({
        bone: bones[i],
        axis: axis.normalize(),
        // 静止时这节手指的指向（模型空间 = 手首局部空间，因为静止四元数是单位）
        dir: dir.clone().normalize(),
        length: dir.length(),
      });
    }
    if (joints.length) {
      // 第一个指节（掌骨末端）离手首还有一段距离，FK 必须从这里起步，
      // 否则会把整根手指当成直接长在手腕上，指尖永远差 0.6 左右够不到目标。
      joints.base = points[0].clone().sub(handPos);
      out[key] = joints;
    }
  }
  return out;
}

// 从一个已经绑定好的模型上量出手部静止基准（模型空间），换装/换模型都要重算。
// 静止姿态下所有骨的局部四元数都是单位四元数（tools/probe-wrist.js 量过），
// 所以骨骼的相对位置就是模型空间的位置，只要扣掉 mesh 自身的朝向。
export function measureHandFrames(mesh) {
  if (!mesh || !mesh.skeleton) return null;
  mesh.updateMatrixWorld(true);
  const meshQ = new THREE.Quaternion();
  mesh.getWorldQuaternion(meshQ);
  const meshInv = meshQ.clone().invert();
  const origin = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
  const modelPos = (b) =>
    new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).sub(origin).applyQuaternion(meshInv);
  const out = {};
  for (const side of ["R", "L"]) {
    const p = side === "R" ? "右" : "左";
    const hand = armBone(mesh, [p + "手首D", p + "手首"]);
    const tip = armBone(mesh, [p + "手先", p + "中指先", p + "中指３", p + "中指1"]);
    const thumb = armBone(mesh, [p + "親指１", p + "親指０", p + "親指1"]);
    if (!hand || !tip || !thumb) continue;
    const handPos = modelPos(hand);
    const frame = handFrame(handPos, modelPos(tip), modelPos(thumb), side);
    if (frame) {
      const arm = armBone(mesh, [p + "腕D"]);
      const elbow = armBone(mesh, [p + "ひじD"]);
      if (arm?.parent && elbow?.parent?.parent === arm && hand.parent?.parent === elbow) {
        frame.shoulder = arm.parent;
      }
      frame.fingers = measureFingers(mesh, p, frame, modelPos, handPos);
      frame.roll = forearmRoll(mesh, p, hand, modelPos);
      out[side] = frame;
    }
  }
  return out.R || out.L ? out : null;
}

// 转肩和身体前倾也会改变前臂的终点朝向。大角度时让指向逐渐跟随前臂，
// 软化折腕，又不会在到达阈值时突然停顿。约定接触点的手势保留原标定。
function easeWristAim(finger, roll, endQ) {
  if (!finger || !roll) return finger;
  const along = roll.axis.clone().applyQuaternion(endQ);
  const aim = new THREE.Vector3().copy(finger).normalize();
  const bend = along.angleTo(aim);
  const start = Math.PI * .15, extra = Math.PI * .05;
  if (bend <= start) return finger;
  const eased = start + extra * Math.tanh((bend - start) / extra);
  return along.applyAxisAngle(along.clone().cross(aim).normalize(), eased);
}

// 套用腕部朝向。stages 与手臂同序：[{ solved, weight, palm }]，palm 里带 R / L 方向。
// 需要父骨（手捩）在**当前姿态**下的朝向，所以要么调用方已经更新过世界矩阵
// （matricesReady），要么这里先补一遍。
// 返回是否有手被真正转动（没有时调用方不用再重算一次）。
export function applyWrist(mesh, frames, stages, { matricesReady = false } = {}) {
  if (!mesh || !mesh.skeleton || !frames) return false;
  const withPalm = (stages || []).filter((s) => s && s.palm);
  if (withPalm.length === 0) {
    // 没有掌心声明也要把手臂归零，否则上一个手势的腕部会留在骨头上
    for (const side of ["R", "L"]) {
      const bone = handBoneOf(mesh, side);
      if (bone) applyForearmRoll(frames[side]?.roll, bone.quaternion.identity());
    }
    return false;
  }
  if (!matricesReady) mesh.updateMatrixWorld(true);

  const meshQ = new THREE.Quaternion();
  mesh.getWorldQuaternion(meshQ);
  const meshInvQ = meshQ.clone().invert();
  let changed = false;
  for (const side of ["R", "L"]) {
    const rest = frames[side];
    const hand = handBoneOf(mesh, side);
    if (!rest || !hand || !hand.parent) continue;
    const parentQ = new THREE.Quaternion();
    hand.parent.getWorldQuaternion(parentQ);
    const parentModelQ = meshInvQ.clone().multiply(parentQ);
    // 用目标上臂和前臂求出腕部的局部转角，再随抬手进度混合一次。
    // 如果用半途的父骨反解终点，手腕会试图提前补完剩余抬臂幅度。
    const shoulderQ = rest.shoulder && meshInvQ.clone().multiply(
      rest.shoulder.getWorldQuaternion(new THREE.Quaternion()));
    const target = new THREE.Quaternion(); // identity = 不接管，跟着前臂走
    for (const stage of withPalm) {
      const palmDir = stage.palm[side];
      if (!palmDir) continue;
      const solved = stage.solved && stage.solved[side];
      // 单手手势的共用 palm 不应扭转另一边的手腕。
      if (stage.solved && !solved) continue;
      const forearm = solved && solved.forearmDir;
      const endQ = shoulderQ && solved?.upper?.isEuler && solved?.elbow?.isEuler
        ? shoulderQ.clone().multiply(new THREE.Quaternion().setFromEuler(solved.upper))
          .multiply(new THREE.Quaternion().setFromEuler(solved.elbow))
        : parentModelQ;
      const shape = stage.shape?.[side];
      const calibrated = !solved || HEART_HANDS[shape] || stage.meet || stage.pinch;
      const basis = !calibrated && rest.surfacePalm ? { fwd: rest.fwd, palm: rest.surfacePalm } : rest;
      const finger = stage.palm["finger" + side] || stage.palm.finger || forearm || null;
      const local = solveWrist(
        basis,
        {
          // 手指默认沿着前臂走：腕部只负责"掌心朝哪"，不会把手指掰到奇怪角度
          finger: calibrated ? finger : easeWristAim(finger, rest.roll, endQ),
          palm: palmDir,
        },
        endQ
      );
      if (!local) continue;
      target.slerp(local, Math.min(1, Math.max(0, Number(stage.weight) || 0)));
      changed = true;
    }
    hand.quaternion.copy(target);
    applyForearmRoll(rest.roll, target);
  }
  if (changed) mesh.updateMatrixWorld(true);
  return changed;
}

// --- 手指 IK -------------------------------------------------------------------
//
// 手指是"三节串联 + 各节共面"的链，所以用 CCD（逐节旋转逼近目标）就够，
// 不需要解析解：三节、几次迭代就收敛，每帧开销可以忽略。
//
// 关键约定：所有计算都在**手首局部空间**做。因为
//   1) 静止时所有骨局部四元数是单位四元数，所以 measureFingers 量到的 dir/axis
//      本来就等于"手首局部空间"下的量；
//   2) 手怎么翻（腕部朝向）不影响手指在该空间里的形状。
// 目标点由调用方先从模型空间换算进来。

// 前向运动学：给定每节角度，返回指尖位置和各关节位置（手首局部空间）
export function fingerFK(joints, angles) {
  const pivots = [];
  // parents[i] = 关节 i 的**父骨朝向**（Q_{i-1}）。前面几节弯了以后，后面那节
  // 的旋转轴在世界里也跟着转，CCD 必须用它来量角度，不能拿静止轴硬套。
  const parents = [];
  const q = new THREE.Quaternion();
  // 链的起点是第一个指节（掌骨末端），不是手腕
  const pos = joints.base ? joints.base.clone() : new THREE.Vector3();
  pivots.push(pos.clone());
  for (let i = 0; i < joints.length; i++) {
    parents.push(q.clone());
    q.multiply(new THREE.Quaternion().setFromAxisAngle(joints[i].axis, angles[i] || 0));
    pos.add(joints[i].dir.clone().applyQuaternion(q).multiplyScalar(joints[i].length));
    pivots.push(pos.clone());
  }
  parents.push(q.clone());
  return { tip: pos.clone(), pivots, parents };
}

// 把 target（手首局部空间）当指尖目标，解三节角度。
// 从指尖往指根逐节旋转：每节只需要把"当前指尖"转到"目标"在垂直于轴的平面上的投影，
// 是闭式的，不用搜索。
export function solveFingerIK(joints, target, { iterations = 14, maxAngle = 2.9, initial = null } = {}) {
  if (!joints || !joints.length) return null;
  const goal = target.clone();
  // 初值决定"解出来长什么样"：从 0 出发会得到伸直着去够的姿态，
  // 从"已经弯着"出发才会保持弧线（比心的两个圆瓣靠的就是这个）。
  const angles = joints.map((_, i) => {
    const v = initial && Number(initial[i]);
    return Number.isFinite(v) ? v : 0;
  });
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = joints.length - 1; i >= 0; i--) {
      const { pivots, tip, parents } = fingerFK(joints, angles);
      const pivot = pivots[i];
      // 轴要换算到当前姿态下：关节 i 的旋转是绕"父骨坐标系里的 axis"，
      // 在世界里就是 parents[i] * axis
      const axis = joints[i].axis.clone().applyQuaternion(parents[i]);
      tmpA.copy(tip).sub(pivot).projectOnPlane(axis);
      tmpB.copy(goal).sub(pivot).projectOnPlane(axis);
      if (tmpA.lengthSq() < 1e-10 || tmpB.lengthSq() < 1e-10) continue;
      tmpA.normalize();
      tmpB.normalize();
      const cross = new THREE.Vector3().crossVectors(tmpA, tmpB);
      const angle = Math.atan2(cross.dot(axis), tmpA.dot(tmpB));
      angles[i] = Math.max(-maxAngle, Math.min(maxAngle, angles[i] + angle));
    }
  }
  const { tip } = fingerFK(joints, angles);
  return { angles, tip, error: tip.distanceTo(goal) };
}

// 拇指和食指指尖相碰的那个点（"比心"/捏的动作）。
// 取两根手指静止指尖的中点再往手腕收一点：两根手指都必须够得着，
// 收得太靠外会有一根伸直也够不到，收得太近会变成握拳。
export function pinchTarget(fingers, ratio = 0.62) {
  if (!fingers || !fingers.index || !fingers.thumb) return null;
  const tip = (key) => {
    const { tip } = fingerFK(fingers[key], fingers[key].map(() => 0));
    return tip;
  };
  const mid = tip("index").add(tip("thumb")).multiplyScalar(0.5);
  const point = mid.multiplyScalar(ratio);
  // 两根手指都不能够不到
  const reach = Math.min(
    (fingers.index.base ? fingers.index.base.length() : 0) + fingers.index.reduce((n, j) => n + j.length, 0),
    (fingers.thumb.base ? fingers.thumb.base.length() : 0) + fingers.thumb.reduce((n, j) => n + j.length, 0)
  );
  if (point.length() > reach * 0.98) point.setLength(reach * 0.98);
  return point;
}

// 相碰点的候选比例：从"两根手指静止指尖的中点"开始，沿着朝手腕的方向收缩。
// 拇指和食指的弯曲平面不一样，共用同一个点经常有一根够不到，所以在这条线上
// 挑一个误差最小的点——谁也不用硬掰。
const PINCH_RATIOS = [0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.24, 0.18];

// 解出"食指和拇指指尖相碰"，写回骨骼。返回两指尖的实际间距（用来验证捏上没有）
export function applyPinch(fingers, weight = 1, ratio = null) {
  if (!fingers || !fingers.index || !fingers.thumb) return null;
  const w = Math.min(1, Math.max(0, Number(weight) || 0));
  // 两根手指的弯曲平面不同，卡在同一个目标点上经常有一根够不到。
  // 所以先各自朝对方"实际落到的指尖位置"去，再把相遇点挪到两者中点，来回几轮，
  // 让它们自己走到都能接受的地方。
  const candidates = ratio == null ? PINCH_RATIOS : [ratio];
  let best = null;
  for (const r of candidates) {
    let target = pinchTarget(fingers, r);
    if (!target) continue;
    let index = null;
    let thumb = null;
    for (let round = 0; round < 5; round++) {
      index = solveFingerIK(fingers.index, target);
      if (!index) break;
      thumb = solveFingerIK(fingers.thumb, index.tip);
      if (!thumb) break;
      target = index.tip.clone().add(thumb.tip).multiplyScalar(0.5);
    }
    if (!index || !thumb) continue;
    // 收尾：用最终的相遇点再各解一次，算真实间距
    const finalIndex = solveFingerIK(fingers.index, target);
    const finalThumb = solveFingerIK(fingers.thumb, target);
    const gap = finalIndex.tip.distanceTo(finalThumb.tip);
    if (!best || gap < best.gap) best = { ratio: r, target, index: finalIndex, thumb: finalThumb, gap };
  }
  if (!best) return null;
  for (const key of ["index", "thumb"]) {
    const joints = fingers[key];
    const angles = best[key].angles;
    for (let i = 0; i < joints.length; i++) {
      joints[i].bone.quaternion.setFromAxisAngle(joints[i].axis, angles[i] * w);
    }
  }
  // 按实际权重重算两指尖间距：w < 1 时它们还没碰上，这是预期的
  const tipOf = (key) => fingerFK(fingers[key], best[key].angles.map((a) => a * w)).tip;
  return {
    gap: tipOf("index").distanceTo(tipOf("thumb")),
    ratio: best.ratio,
    target: best.target,
    solved: { index: best.index, thumb: best.thumb },
  };
}

// --- 手指形状 -----------------------------------------------------------------
//
// 手型为每根手指的总弯曲量（弧度，0 = 伸直）。指根张角独立，弯曲时联动三节。
// 比心分别校准指根张角和每节的屈曲比例。
//
// 键名：index 食指 / middle 中指 / ring 无名指 / pinky 小指 / thumb 拇指
export const CURL_SPLIT = [0.28, 0.44, 0.28];
// 比心的指尖位置在蒙皮模型上专门标定过，保留未单独指定的分配。
const HEART_SPLIT = {
  index: [0.184, 0.427, 0.389],
  middle: [0.174, 0.426, 0.4],
  thumb: [0.385, 0.36, 0.255],
};
const MAX_CURL = { index: 2.34, middle: 2.24, ring: 2.67, pinky: 2.6, thumb: 1.43 };

// 1883 的食指、中指指根埋在掌垫里。松弛时从指根带动，握拳时指根到达
// 上限就让中节继续弯曲，末节随动，避免指尖折成钩。拇指从根部对掌。
const JOINT_SPLIT = {
  index:  [.34, .43, .23], middle: [.35, .43, .22],
  ring:   [.29, .452, .258], pinky: [.302, .437, .261],
  thumb:  [.60, .235, .165],
};
const ROOT_LIMIT = { index: .345, middle: .46 };
// 指根超出的屈曲量按 64% / 36% 转给中节和末节，总弯曲量不变。
const ROOT_REDISTRIBUTION = [-1, .64, .36];

export const HAND_SHAPES = {
  ...Object.fromEntries(Object.entries(HEART_HANDS).map(([id, hand]) => [id, hand.curl])),
  // 招手时指尖留一点弧度，小指更放松。
  open: { index: .055, middle: .082, ring: .13, pinky: .17, thumb: .105 },
  // 握拳
  fist: { index: 2.29, middle: 2.23, ring: 2.23, pinky: 2.28, thumb: 1.38 },
  // 剪刀手：食指中指伸直，其余收起来
  peace: { index: .05, middle: .065, ring: 2.28, pinky: 2.34, thumb: 1.39 },
  // 指一下
  point: { index: .07, middle: 2.23, ring: 2.23, pinky: 2.28, thumb: 1.35 },
  // 半个心：食指弯下来、拇指靠近，其余收着（近似"比心"，做不到指尖精确相碰）
  heart: { index: 1.5, middle: 2.22, ring: 2.5, pinky: 2.4, thumb: 1.3 },
  // 叉腰：五指并起来贴在腰上，不是张着
  hip: { index: .32, middle: .385, ring: .43, pinky: .48, thumb: .23 },
  // 自然放松：稍微收一点，比完全伸直的"桨手"自然
  relaxed: { index: .29, middle: .39, ring: .47, pinky: .55, thumb: .20 },
  kitten: { index: 1.11, middle: 1.21, ring: 1.32, pinky: 1.38, thumb: .48 },
  promise: { index: 2.29, middle: 2.23, ring: 2.23, pinky: .09, thumb: 1.38 },
  fan: { index: .07, middle: .12, ring: .15, pinky: .24, thumb: .13 },
};

// 掌指关节的张角，正值朝拇指。剪刀手需要让两根伸直的手指分开形成 V。
const SPREAD = {
  ...Object.fromEntries(Object.entries(HEART_HANDS).map(([id, hand]) => [id, hand.spread])),
  relaxed: { index: -.038, middle: .005, ring: .026, pinky: .05, thumb: -.065 },
  hip:     { index: -.045, middle: .005, ring: .035, pinky: .065, thumb: -.075 },
  open:    { index: .045, middle: .02, ring: -.02, pinky: -.075, thumb: .035 },
  fist:    { index: .046, middle: .003, ring: .018, pinky: .052, thumb: .105 },
  peace:   { index: .252, middle: -.212, ring: .015, pinky: .045, thumb: -.18 },
  point:   { index: .024, middle: .003, ring: .018, pinky: .052, thumb: -.112 },
  kitten:  { index: .06, middle: .018, ring: -.025, pinky: -.062, thumb: .19 },
  promise: { index: .046, middle: .003, ring: .018, pinky: -.15, thumb: .105 },
  fan:     { index: .13, middle: .045, ring: -.025, pinky: -.166, thumb: .15 },
};

// 从动作声明里取手型：{ R, L }（各自是 HAND_SHAPES 的名字或 null），没有就返回 null
export function shapeOf(spec) {
  if (!spec) return null;
  const both = spec.handShape || null;
  const R = spec.handShapeR || both;
  const L = spec.handShapeL || both;
  if (!R && !L) return null;
  return { R, L };
}

export function gestureShape(name) {
  return shapeOf(GESTURE_TARGETS[name]);
}

// 从动作声明里取"要不要捏"：{ R, L }（布尔），没有就返回 null
export function pinchOf(spec) {
  if (!spec || !spec.pinch) return null;
  const both = spec.pinch;
  const R = spec.pinchR != null ? spec.pinchR : both;
  const L = spec.pinchL != null ? spec.pinchL : both;
  if (!R && !L) return null;
  return { R: Boolean(R), L: Boolean(L), ratio: spec.pinchRatio ?? null };
}

export function gesturePinch(name) {
  return pinchOf(GESTURE_TARGETS[name]);
}

export function gestureMeet(name) {
  return meetOf(GESTURE_TARGETS[name]);
}

// 捏的动作要盖在手指形状之上：先按 shape 把所有手指收起来，再把食指和拇指
// 单独 IK 到相遇点。所以调用方要在 applyFingers 之后调这个。
export function applyPinchStages(mesh, frames, stages) {
  if (!mesh || !frames) return false;
  let applied = false;
  for (const side of ["R", "L"]) {
    const rest = frames[side];
    if (!rest || !rest.fingers) continue;
    // 优先级最高的那个说"要捏"的 stage 说了算（和手臂链同序）
    let chosen = null;
    for (const stage of stages || []) {
      if (stage && stage.pinch && stage.pinch[side]) chosen = stage;
    }
    if (!chosen) continue;
    const res = applyPinch(rest.fingers, Math.min(1, Math.max(0, Number(chosen.weight) || 0)), chosen.pinch.ratio);
    if (res) applied = true;
  }
  return applied;
}

// --- 跨手的相遇点（双手比心） ---------------------------------------------------
//
// 比心要求"左手指尖和右手指尖碰在同一个点"。单个手的 pinch 做不到这件事，
// 因为相遇点在**模型空间**里，而手指 IK 是在手首局部空间里解的。
// 这里把模型空间的点换算到每只手自己的局部空间，再各解各的。

// 种子弯曲量按三节的分配比例（和手型的 CURL_SPLIT 一致）
const FINGER_SEED_SPLIT = [0.45, 0.35, 0.2];

export function meetOf(spec) {
  if (!spec || !spec.meet) return null;
  const { index, thumb } = spec.meet;
  if (!index && !thumb) return null;
  return { index: index || null, thumb: thumb || null };
}

// stage.meet = { index: {x,y,z}, thumb: {x,y,z} }（模型空间）
export function applyMeetStages(mesh, frames, stages, { matricesReady = false } = {}) {
  if (!mesh || !mesh.skeleton || !frames) return false;
  const withMeet = (stages || []).filter((s) => s && s.meet);
  if (withMeet.length === 0) return false;
  if (!matricesReady) mesh.skeleton.bones.forEach((b) => b.updateMatrixWorld());

  const meshQ = new THREE.Quaternion();
  mesh.getWorldQuaternion(meshQ);
  const meshInvQ = meshQ.clone().invert();
  const meshPos = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);

  // 每只手的手首模型变换，后面反复用
  const ctx = {};
  for (const side of ["R", "L"]) {
    const rest = frames[side];
    const hand = handBoneOf(mesh, side);
    if (!rest || !rest.fingers || !hand) continue;
    const handModelPos = new THREE.Vector3()
      .setFromMatrixPosition(hand.matrixWorld)
      .sub(meshPos)
      .applyQuaternion(meshInvQ);
    const handWorldQ = new THREE.Quaternion();
    hand.getWorldQuaternion(handWorldQ);
    const handModelQ = meshInvQ.clone().multiply(handWorldQ);
    ctx[side] = { rest, handModelPos, handModelQ, invQ: handModelQ.clone().invert(), solved: {} };
  }
  if (!ctx.R && !ctx.L) return false;

  // 最高优先级的那个说了算（和手臂链同序）
  let chosen = null;
  for (const stage of withMeet) chosen = stage;
  const weight = Math.min(1, Math.max(0, Number(chosen && chosen.weight) || 0));
  if (!chosen || !chosen.meet || weight <= 0) return false;

  // 某根手指的指尖当前落在模型空间的哪
  const modelTip = (side, key) => {
    const c = ctx[side];
    if (!c) return null;
    const joints = c.rest.fingers[key];
    if (!joints) return null;
    const angles = c.solved[key] || joints.map(() => 0);
    return fingerFK(joints, angles)
      .tip.clone()
      .applyQuaternion(c.handModelQ)
      .add(c.handModelPos);
  };

  const solveTo = (key, point, seedAngles) => {
    for (const side of ["R", "L"]) {
      const c = ctx[side];
      if (!c) continue;
      const joints = c.rest.fingers[key];
      if (!joints) continue;
      const local = point.clone().sub(c.handModelPos).applyQuaternion(c.invQ);
      const prev = c.solved[key];
      const s = solveFingerIK(joints, local, {
        // 已经解过就从上一轮的角度继续，才能保持弯出来的弧
        initial: prev || seedAngles || null,
      });
      if (s) c.solved[key] = s.angles;
    }
  };

  let applied = false;
  for (const key of ["index", "thumb"]) {
    const spec = chosen.meet[key];
    if (!spec) continue;
    if (spec === "auto" || (typeof spec === "object" && spec.auto)) {
      // 不预设绝对坐标：让两只手的指尖**互相收敛到中点**。
      // 拇指的弯曲平面几乎只能横向动，硬指定一个上下偏移的点它够不到，
      // 所以位置由当前姿态自己决定，只留一个可选偏移去"撑开"心形。
      const bias = new THREE.Vector3(
        (spec && spec.biasX) || 0,
        (spec && spec.biasY) || 0,
        (spec && spec.biasZ) || 0
      );
      // seed 让"够到这个点"的解保持弯着的形状（不写就从伸直开始解）
      const seed = Number(spec.seed);
      const seedAngles = Number.isFinite(seed) && seed > 0
        ? FINGER_SEED_SPLIT.map((k) => seed * k)
        : null;
      for (let round = 0; round < 4; round++) {
        const rTip = modelTip("R", key);
        const lTip = modelTip("L", key);
        if (!rTip || !lTip) break;
        const mid = rTip.add(lTip).multiplyScalar(0.5).add(bias);
        solveTo(key, mid, round === 0 ? seedAngles : null);
      }
    } else {
      solveTo(key, new THREE.Vector3(spec.x, spec.y, spec.z));
    }
    applied = true;
  }
  if (!applied) return false;

  for (const side of ["R", "L"]) {
    const c = ctx[side];
    if (!c) continue;
    for (const key of ["index", "thumb"]) {
      const angles = c.solved[key];
      if (!angles) continue;
      const joints = c.rest.fingers[key];
      for (let i = 0; i < joints.length; i++) {
        joints[i].bone.quaternion.setFromAxisAngle(joints[i].axis, angles[i] * weight);
      }
    }
  }
  return true;
}
function shapeForStage(stage, side) {
  if (stage.solved && !stage.solved[side]) return null;
  const name = stage.shape && stage.shape[side];
  if (!name) return null;
  return typeof name === "string" ? HAND_SHAPES[name] || null : name;
}

// 套用手指形状。和腕部共用同一批 stage（优先级链一致），但**不需要**世界矩阵：
// 每节的弯曲轴是静止模型空间的轴，而骨头的局部旋转正是相对父骨、随父骨一起转的，
// 所以手怎么翻都不影响弯曲方向。
export function applyFingers(mesh, frames, stages, { resting = false, idle } = {}) {
  if (!mesh || !frames) return false;
  const withShape = (stages || []).filter(s => s?.shape || s?.fingerMotion);
  const spreadRotation = new THREE.Quaternion();
  let changed = false;
  for (const side of ["R", "L"]) {
    const rest = frames[side];
    if (!rest || !rest.fingers) continue;
    const keys = Object.keys(rest.fingers);
    const totals = {}, spreads = {}, angles = {};
    // API 的空 stages 默认仍然清零。角色姿态显式选用自然手，覆盖时逐节淡出。
    for (const key of keys) {
      totals[key] = resting ? (HAND_SHAPES.relaxed[key] || 0) + (idle?.[key + side] || 0) : 0;
      spreads[key] = resting ? SPREAD.relaxed[key] || 0 : 0;
    }
    for (const stage of withShape) {
      if (stage.solved && !stage.solved[side]) continue;
      const shape = shapeForStage(stage, side);
      const offsets = stage.fingerMotion?.[side];
      if (!shape && !offsets) continue;
      const spread = SPREAD[stage.shape?.[side]];
      const hand = HEART_HANDS[stage.shape?.[side]];
      const w = Math.min(1, Math.max(0, Number(stage.weight) || 0));
      if (w <= 0) continue;
      for (const key of keys) {
        const offset = Number(offsets?.[key]) || 0;
        const angle = (shape ? Number(shape[key]) || 0 : totals[key]) + offset;
        const target = THREE.MathUtils.clamp(angle, 0, MAX_CURL[key] ?? 2.6);
        // 比心时第二节和指尖的弧度要分别可调。中断时也要逐节混合回其他手型。
        const custom = hand && (hand.joints?.[key] || HEART_SPLIT[key] || CURL_SPLIT);
        const limit = ROOT_LIMIT[key];
        if (custom || angles[key] || limit) {
          const base = JOINT_SPLIT[key] || CURL_SPLIT;
          const parts = angles[key] ??= base.map(f => totals[key] * f);
          const excess = custom ? 0 : Math.max(0, base[0] * target - (limit ?? Infinity));
          for (let i = 0; i < parts.length; i++) {
            const bend = (custom || base)[i] * target + excess * ROOT_REDISTRIBUTION[i];
            parts[i] += (bend - parts[i]) * w;
          }
        }
        totals[key] += (target - totals[key]) * w;
        if (shape) {
          // 指尖星光和开心欢呼中，四指弯曲时并拢，松开时再逐根展开。
          let splay = spread?.[key] || 0;
          if (spread === SPREAD.fan && key !== "thumb") {
            const close = THREE.MathUtils.smoothstep(target, .28, 1.86);
            splay = THREE.MathUtils.lerp(splay, SPREAD.fist[key] || 0, close);
          }
          spreads[key] += (splay - spreads[key]) * w;
        }
      }
    }
    for (const key of keys) {
      const joints = rest.fingers[key];
      const total = totals[key] || 0;
      const spread = rest.spreadAxis ? spreads[key] : 0;
      if (total !== 0 || spread !== 0) changed = true;
      const split = JOINT_SPLIT[key] || CURL_SPLIT;
      for (let i = 0; i < joints.length; i++) {
        const q = joints[i].bone.quaternion.setFromAxisAngle(joints[i].axis, angles[key]?.[i] ?? total * split[i]);
        if (i === 0 && spread) q.premultiply(spreadRotation.setFromAxisAngle(rest.spreadAxis, spread));
      }
    }
  }
  return changed;
}

// 按权重把若干"手臂方案"依次叠到基础姿态上。
// stages 形如 [{ solved: { R: { upper, elbow }, L: {...} } | null, weight }]，
// 顺序 = 优先级，后面的按自己的 weight 覆盖前面（与 pet.js 里原本的
// mix(base, body, gesture) 语义完全一致）。
// which: "upper" = 上臂，其余 = 手肘。
export function blendArmStages(base, stages, side, which = "upper") {
  let pose = { x: base.x, y: base.y, z: base.z };
  for (const stage of stages || []) {
    if (!stage || !(Number(stage.weight) > 0)) continue;
    const solved = stage.solved && stage.solved[side];
    const target = solved && (which === "elbow" ? solved.elbow : solved.upper);
    if (!target) continue;
    const w = Math.min(1, Math.max(0, Number(stage.weight) || 0));
    if (target.isEuler && w < 1) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.x, pose.y, pose.z));
      q.slerp(new THREE.Quaternion().setFromEuler(target), w);
      const value = new THREE.Euler().setFromQuaternion(q);
      pose = { x:value.x, y:value.y, z:value.z };
      continue;
    }
    pose = {
      x: pose.x * (1 - w) + target.x * w,
      y: pose.y * (1 - w) + target.y * w,
      z: pose.z * (1 - w) + target.z * w,
    };
  }
  return pose;
}
