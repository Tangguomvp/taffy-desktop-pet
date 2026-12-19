import { beat, gesture } from "./gesture-pack.mjs";

// 拇指横向张开，四指从近端到末端逐节向下扣出心形上缘。
export const DOUBLE_HAND = {
  curl: { index: 1.77, middle: 1.895, ring: 1.94, pinky: 2.04, thumb: .94 },
  spread: { index: -.068, middle: -.052, ring: -.027, pinky: -.027, thumb: .53 },
  joints: {
    index: [0,.46,.54], middle: [0,.465,.535], ring: [0,.50,.50], pinky: [0,.50,.50],
    thumb: [1,0,0],
  },
};

const doubleHeart = gesture(.31, .76, (p, w, arc) => {
  const join = beat(p, .22, .385, .69, .815);
  const offer = beat(p, .37, .487, .554, .717);
  const tilt = beat(p, .29, .477, .564, .796);
  const glance = beat(p, .097, .244, .264, .409);
  const up = .14 * offer - .28 * arc;
  const out = .72 * (w - join) + .26 * arc;
  const forward = .13 * offer - .25 * arc;
  // 先在胸前拢出两个圆弧，小指先弯，食指和拇指最后合拢。
  // 手指接触后附加弯曲与抬肩都归零，保留标定好的手型和接触点。
  const fingertips = {};
  for (const [i, name] of ["pinky", "ring", "middle", "index", "thumb"].entries()) {
    const curl = name === "thumb" ? .45 : .96;
    for (const side of ["R","L"]) {
      const t = .016 * i + (side === "L" ? .012 : 0);
      fingertips[name + side] = -curl * (w - beat(p, .142 + t, .297 + t, .761 - t, .87 - t));
    }
  }
  return {
    ...fingertips,
    shoulderR: .037 * arc, shoulderL: .032 * arc,
    // 手掌分开时顺着前臂向前转，避免为了保持心形把手腕往内折。
    targetXOffset: -out, targetXOffsetL: out, heartArc: arc + .38 * (w - join),
    targetYOffset: up, targetYOffsetL: up,
    targetZOffset: forward, targetZOffsetL: forward,
    headZ: .245 * tilt, headX: .082 * glance - .052 * tilt, headY: -.078 * tilt,
    bodyX: .026 * w, wink: beat(p, .41, .476, .527, .60),
  };
});

export const DOUBLE_HEART = {
  id: "doubleHeart", name: "双手比心", duration: 3650, emotion: "smile",
  line: "大大的心，全部送给你喵！", phase: .52, arms: "both", sampler: doubleHeart,
  target: {
    R: { x: -.725, y: 9.22, z: 2.40 }, L: { x: .825, y: 9.14, z: 2.40 },
    elbowDirR: { x: -.85, y: -1, z: .3 }, elbowDirL: { x: .85, y: -1, z: .3 },
    palmR: { x: .544, y: -.622, z: .564 }, palmL: { x: -.544, y: -.622, z: .564 },
    fingerR: m => ({ x: .734, y: .678, z: .04 + .64 * (m.heartArc || 0) }),
    fingerL: m => ({ x: -.734, y: .678, z: .04 + .64 * (m.heartArc || 0) }),
    handShape: "doubleHeart",
  },
};
