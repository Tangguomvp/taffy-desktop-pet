// 次级运动。头发根据头部旋转和起伏回弹，裙摆跟随转身与重心横移。
// 两组弹簧从当前姿态取样，始终在绑定时的静息姿态上叠加偏转。

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ---------- 四元数（{x,y,z,w}，字段和 three 一致） ----------
export function quatMultiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
export function quatConjugate(a) {
  return { x: -a.x, y: -a.y, z: -a.z, w: a.w };
}
export function quatFromAxisAngle(axis, angle) {
  const len = Math.hypot(axis.x, axis.y, axis.z) || 1;
  const half = angle * 0.5;
  const s = Math.sin(half) / len;
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(half) };
}
// 世界坐标系下的角速度（rad/s）：由两帧世界四元数差求得
export function angularVelocity(prev, now, dt) {
  if (!(dt > 1e-6)) return { x: 0, y: 0, z: 0 };
  const q = quatMultiply(now, quatConjugate(prev));
  const s = Math.hypot(q.x, q.y, q.z);
  if (s < 1e-8) return { x: 0, y: 0, z: 0 };
  // q 和 -q 表示同一朝向。跨过 180° 时 getWorldQuaternion 可能换符号，
  // 要沿较短圆弧求差，否则会把很小的转动当成反向整圈。
  const angle = 2 * Math.atan2(s, Math.abs(q.w)) * (q.w < 0 ? -1 : 1);
  const k = angle / s / dt;
  return { x: q.x * k, y: q.y * k, z: q.z * k };
}

// 弹簧积分（半隐式欧拉）：state = {value, velocity}
export function springStep(state, target, dt, stiffness, damping) {
  const accel = (target - state.value) * stiffness - state.velocity * damping;
  state.velocity += accel * dt;
  state.value += state.velocity * dt;
  return state;
}

// 骨骼名 → 头发链信息：Hair_1_14 / M-HairA_3_3 / HairD_2_5
// 第一段数字是链上第几节（0 是挂在头上的根），第二段是第几束
const HAIR_RE = /^(?:M-)?Hair([A-E]?)_(\d+)_(\d+)$/;
export function isHairBone(name) {
  const m = HAIR_RE.exec(name);
  if (!m) return null;
  const depth = Number(m[2]);
  if (!(depth >= 1)) return null; // 第 0 节是根，不动它
  return { chain: (m[1] || "main") + "#" + m[3], depth, mirrored: name.startsWith("M-") };
}
export function collectHairBones(names) {
  const out = [];
  names.forEach((name, index) => {
    const info = isHairBone(name);
    if (info) out.push({ index, name, ...info });
  });
  return out;
}

// 越靠链尾：越软、偏得越多（甩鞭感）
export function springParams(depth) {
  const d = Math.max(1, depth);
  return {
    stiffness: 120 * Math.pow(0.58, d - 1),
    damping: 9.5 * Math.pow(0.9, d - 1),
    // 幅度要克制：骨骼是串起来的，5 节各自 0.26rad 会叠成 74°，看起来就是"甩飞了"
    lagGain: 0.03 * Math.pow(1.12, d - 1),
    maxAngle: 0.10 + 0.02 * (d - 1),
  };
}

function spring() {
  return { value: 0, velocity: 0 };
}

function clearSpring(state) {
  state.value = state.velocity = 0;
}

// 同一深度的发束共用一组弹簧。角速度分量分别积分，让头反向时
// 发丝保留上一帧的惯性，避免把尚未回弹的角度直接翻到另一边。
function createHairRig(THREE, bones) {
  const head = bones.find((b) => b.name === "頭") ||
    bones.find((b) => /^(头|Head|head)$/.test(b.name));
  const picked = collectHairBones(bones.map((b) => b.name));
  if (!head || !picked.length) return null;

  const layers = new Map();
  for (const { index, depth } of picked) {
    if (!layers.has(depth)) {
      layers.set(depth, {
        params: springParams(depth),
        x: spring(), y: spring(), z: spring(), bob: spring(), items: [],
      });
    }
    const bone = bones[index];
    layers.get(depth).items.push({ bone, rest: bone.quaternion.clone() });
  }
  // 根部在前，便于把世界空间的偏转转换到已更新过的父骨上。
  const ordered = [...layers.keys()].sort((a, b) => a - b).map((depth) => layers.get(depth));
  const prev = new THREE.Quaternion();
  const now = new THREE.Quaternion();
  const parent = new THREE.Quaternion();
  const offset = new THREE.Quaternion();
  const bobOffset = new THREE.Quaternion();
  const pitch = new THREE.Vector3(1, 0, 0);
  const axis = new THREE.Vector3();
  const pos = new THREE.Vector3();
  let prevY = null;

  function reset() {
    prevY = null;
    for (const layer of ordered) {
      for (const state of [layer.x, layer.y, layer.z, layer.bob]) clearSpring(state);
      for (const { bone, rest } of layer.items) bone.quaternion.copy(rest);
      layer.moving = false;
    }
  }

  function update(dt, gain, steps, h) {
    head.getWorldQuaternion(now);
    head.getWorldPosition(pos);
    if (prevY === null) {
      prev.copy(now);
      prevY = pos.y;
      return;
    }
    const omega = angularVelocity(prev, now, dt);
    const speed = Math.hypot(omega.x, omega.y, omega.z);
    const targetBob = clamp(-(pos.y - prevY) / dt * 0.008, -0.10, 0.10) * gain;
    prev.copy(now);
    prevY = pos.y;

    for (const layer of ordered) {
      const { params: p, x, y, z, bob } = layer;
      const damping = p.damping * (gain < 0.5 ? 1.8 : 1);
      const scale = speed > 1e-6 ? -Math.min(speed * p.lagGain, p.maxAngle) * gain / speed : 0;
      for (let i = 0; i < steps; ++i) {
        springStep(x, omega.x * scale, h, p.stiffness, damping);
        springStep(y, omega.y * scale, h, p.stiffness, damping);
        springStep(z, omega.z * scale, h, p.stiffness, damping);
        springStep(bob, targetBob, h, p.stiffness * 0.8, damping);
      }
      axis.set(x.value, y.value, z.value);
      const angle = axis.length();
      const moving = angle > 1e-4 || Math.abs(bob.value) > 1e-4;
      if (moving) {
        offset.setFromAxisAngle(axis.normalize(), Math.min(angle, p.maxAngle));
        offset.multiply(bobOffset.setFromAxisAngle(pitch, clamp(bob.value, -0.22, 0.22)));
        for (const { bone, rest } of layer.items) {
          bone.parent.getWorldQuaternion(parent);
          bone.quaternion.copy(parent).invert().multiply(offset).multiply(parent).multiply(rest);
        }
      } else if (layer.moving) {
        for (const { bone, rest } of layer.items) bone.quaternion.copy(rest);
      }
      layer.moving = moving;
    }
  }

  return { bones: picked.length, reset, update };
}

// 1883 的裙片是围绕下半身排列的 24 条骨链。只有结构完整时才启用，
// 避免误动导入模型里碰巧也叫 Q 的骨骼。原裙和自制裙都受前两节控制。
function createSkirtRig(THREE, mesh, bones) {
  const byName = new Map(bones.map((bone) => [bone.name, bone]));
  const waist = byName.get("下半身");
  if (!waist) return null;
  const panels = [];
  const center = new THREE.Vector3();
  for (let i = 0; i < 24; ++i) {
    const root = byName.get("Q_0_" + i);
    const mid = byName.get("Q_1_" + i);
    if (root?.parent !== waist || mid?.parent !== root) return null;
    panels.push({ root, mid, topRest: root.quaternion.clone(), midRest: mid.quaternion.clone() });
    center.add(root.position);
  }
  center.divideScalar(panels.length);
  for (const panel of panels) {
    const radial = panel.root.position.clone().sub(center);
    radial.y = 0;
    if (radial.lengthSq() < 1e-6) return null;
    panel.radial = radial.normalize();
  }

  const prev = new THREE.Quaternion();
  const now = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const twist = spring();
  const sway = spring();
  let prevX = null;
  let moving = false;

  function reset() {
    prevX = null;
    clearSpring(twist);
    clearSpring(sway);
    for (const { root, mid, topRest, midRest } of panels) {
      root.quaternion.copy(topRest);
      mid.quaternion.copy(midRest);
    }
    moving = false;
  }

  function update(dt, gain, steps, h) {
    waist.getWorldQuaternion(now);
    // 转圈看世界角速度，横移只看模型内的重心变化，转向不应引起假侧移。
    mesh.worldToLocal(waist.getWorldPosition(pos));
    if (prevX === null) {
      prev.copy(now);
      prevX = pos.x;
      return;
    }
    const yawRate = angularVelocity(prev, now, dt).y;
    const turn = clamp(-yawRate * 0.055 * gain, -0.048, 0.048);
    const shift = clamp(-(pos.x - prevX) / dt * 0.04 * gain, -0.025, 0.025);
    prev.copy(now);
    prevX = pos.x;
    for (let i = 0; i < steps; ++i) {
      springStep(twist, turn, h, 170, 18);
      springStep(sway, shift, h, 140, 16);
    }

    const wasMoving = moving;
    moving = Math.abs(twist.value) + Math.abs(sway.value) > 1e-5;
    if (!moving && !wasMoving) return;
    for (const { root, mid, topRest, midRest, radial } of panels) {
      // 各裙片绕径向轴偏转，裙边沿圆周切线跟随转身。两节合计不超过 3°，
      // 不直接上提裙摆，也不对裙边、蕾丝和围裙分别施力。
      axis.set(radial.x * twist.value, 0, radial.z * twist.value + sway.value);
      const angle = moving ? Math.min(axis.length(), 0.052) : 0;
      axis.normalize();
      root.quaternion.setFromAxisAngle(axis, angle * 0.7).multiply(topRest);
      mid.quaternion.setFromAxisAngle(axis, angle * 0.3).multiply(midRest);
    }
  }

  return { bones: panels.length * 2, reset, update };
}

export function createSecondaryRig(THREE, mesh, options = {}) {
  const bones = mesh?.skeleton?.bones || [];
  const hair = createHairRig(THREE, bones);
  const skirt = createSkirtRig(THREE, mesh, bones);
  const strength = options.strength ?? 1;
  return {
    enabled: Boolean(hair || skirt),
    bones: (hair?.bones || 0) + (skirt?.bones || 0),
    reset() {
      hair?.reset();
      skirt?.reset();
    },
    // drive 为 0 时停止施力，已有的偏转仍然平滑收回。
    update(dt, drive = 1) {
      if (!Number.isFinite(dt) || dt <= 1e-6) return;
      const gain = clamp(drive, 0, 1) * strength;
      const span = Math.min(dt, 0.1);
      const steps = Math.ceil(span * 120);
      const h = span / steps;
      hair?.update(dt, gain, steps, h);
      skirt?.update(dt, gain, steps, h);
    },
  };
}
