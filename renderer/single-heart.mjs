import { beat, gesture } from "./gesture-pack.mjs";

// 右手指尖错开深度，在镜头里交叉。三根收起来的手指给拇指留出空间。
export const SINGLE_HAND = {
  curl: { index: 1.25, middle: 2.22, ring: 2.65, pinky: 2.58, thumb: .005 },
  spread: { index: .296, middle: 0, ring: -.04, pinky: -.085, thumb: .025 },
  joints: { index: [.687, .207, .106] },
};

const singleHeart = gesture(.26, .79, (p, w, arc) => {
  const pinch = beat(p, .205, .366, .713, .82);
  const extend = beat(p, .253, .431, .493, .614);
  const bounce = beat(p, .56, .646, .661, .773);
  const tilt = beat(p, .21, .426, .578, .839);
  const glance = beat(p, .055, .181, .215, .37);
  const lift = .3 * extend + .195 * bounce;
  return {
    shoulderR: .059 * w + .033 * extend + .017 * bounce,
    targetXOffset: -.16 * arc + .16 * extend - .11 * bounce,
    targetYOffset: -.3 * arc + lift, targetZOffset: .37 * extend + .225 * bounce,
    // 先蜷小指，食指与拇指最后才交叉。比心的两拍保持同一个接触位置。
    pinkyR: -.94 * (w - beat(p, .089, .207, .795, .891)),
    ringR: -1.08 * (w - beat(p, .116, .247, .769, .873)),
    middleR: -.98 * (w - beat(p, .153, .286, .747, .854)),
    indexR: .63 * (pinch - w), thumbR: .22 * (w - pinch),
    headX: .056 * glance - .05 * tilt + .079 * bounce, headZ: -.216 * tilt - .099 * bounce,
    headY: .05 * w - .168 * glance, bodyZ: -.058 * tilt, bodyX: .062 * extend,
    upperY: .052 * w, wink: beat(p, .36, .435, .492, .57),
  };
});

export const SINGLE_HEART = {
  id: "singleHeart", name: "单手比心", duration: 3200, emotion: "smile",
  line: "啾！送你一颗小心心喵～", phase: .48, arms: "right", sampler: singleHeart,
  target: {
    R: { x: -2.95, y: 10.4, z: 2.04 },
    elbowDirR: { x: -.06, y: -1, z: .3 },
    palm: { x: .956, y: .021, z: .292 }, finger: { x: -.171, y: .847, z: .502 },
    handShape: "singleHeart",
  },
};
