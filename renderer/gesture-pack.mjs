import { phaseEnvelope } from "./motion.mjs";

// 起点、到位、停留结束、回位。先后错开的几个包络分别控制手、肩和头。
export function beat(p, start, peak, hold, end) {
  const span = end - start;
  return phaseEnvelope((p - start) / span, (peak - start) / span, (hold - start) / span);
}

// 抬手和放手时绕过袖口与裙边。用 4w(1-w) 保证掌位到达目标时偏移精确归零。
export function gesture(attack, release, sample) {
  return progress => {
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    const weight = phaseEnvelope(p, attack, release);
    const pose = {
      weight, shoulderR: 0, shoulderL: 0,
      targetXOffset: 0, targetYOffset: 0, targetZOffset: 0,
      targetXOffsetL: 0, targetYOffsetL: 0, targetZOffsetL: 0,
      headX: 0, headY: 0, headZ: 0, bodyX: 0, bodyZ: 0, upperY: 0,
    };
    if (weight > 0) Object.assign(pose, sample(p, weight, 4 * weight * (1 - weight)));
    return pose;
  };
}

// 左手在肩旁等一拍，再向镜头送出掌心，接触后短促地收肘卸力。
const highFive = gesture(0.286, 0.69, (p, w, arc) => {
  const prep = beat(p, 0.17, 0.273, 0.30, 0.447);
  const push = beat(p, 0.29, 0.458, 0.495, 0.67);
  const recoil = beat(p, 0.49, 0.594, 0.594, 0.76);
  const lean = beat(p, 0.235, 0.424, 0.466, 0.65);
  const nod = beat(p, 0.408, 0.57, 0.57, 0.83);
  // 食指先迎上去，小指最后张开。击中后从掌缘开始回卷。
  const curl = delay => beat(p - delay, .11, .255, .283, .418)
    + .84 * beat(p + delay, .504, .617, .64, .824);
  return {
    shoulderL: .052 * w + .034 * push - .022 * recoil,
    wink: beat(p, .369, .446, .498, .603),
    indexL: .23 * curl(0), middleL: .31 * curl(.014),
    ringL: .42 * curl(.028), pinkyL: .54 * curl(.042),
    thumbL: .16 * curl(.021),
    targetXOffsetL: 0.24 * arc + 0.1 * prep - 0.39 * push,
    // 前倾和转肩会压低击掌点，蓄力时先沉腕，伸掌才有向上的弧线。
    targetYOffsetL: -0.32 * arc - 0.44 * prep + 0.68 * push - 0.22 * recoil,
    targetZOffsetL: -0.16 * prep + 0.91 * push - 0.12 * recoil,
    upperY: 0.07 * prep - 0.094 * lean,
    bodyX: -0.048 * prep + 0.084 * lean - 0.018 * recoil,
    bodyZ: 0.025 * lean,
    headX: -0.084 * lean + 0.12 * nod,
    headY: 0.12 * lean,
    headZ: -0.092 * w,
  };
});

// 藏好双眼，右手先挪开一条缝再合拢，最后两手一起打开。
const peekaboo = gesture(0.222, 0.812, (p, w, arc) => {
  const cover = beat(p, 0.19, 0.306, 0.57, 0.713);
  const peek = beat(p, 0.348, 0.445, 0.492, 0.578);
  const reveal = beat(p, 0.573, 0.704, 0.819, 0.953);
  const tilt = beat(p, 0.36, 0.478, 0.495, 0.589);
  const out = 0.64 * arc + 0.56 * (w - cover) + 0.97 * reveal;
  const down = 0.53 * arc + 0.45 * (w - cover) + 0.26 * reveal;
  const depth = 0.02 * cover - 0.17 * reveal;
  const flutter = delay => .55 * beat(p - delay, .352, .416, .436, .528)
    + beat(p - delay, .58, .646, .659, .746);
  const fold = delay => beat(p - delay, .13, .202, .219, .301);
  return {
    shoulderR: .018 * w - .037 * peek - .063 * reveal,
    shoulderL: .018 * w - .063 * reveal,
    indexR: .12 * fold(0) + .09 * flutter(0), indexL: .12 * fold(.009) + .09 * reveal,
    middleR: .16 * fold(.006) + .14 * flutter(.011), middleL: .16 * fold(.014) + .11 * reveal,
    ringR: .21 * fold(.012) + .23 * flutter(.022), ringL: .21 * fold(.02) + .14 * reveal,
    pinkyR: .33 * fold(.018) + .34 * flutter(.033), pinkyL: .33 * fold(.026) + .18 * reveal,
    targetXOffset: -out - 1.09 * peek, targetXOffsetL: out - .064 * tilt,
    targetYOffset: -down - 0.32 * peek, targetYOffsetL: -down,
    targetZOffset: depth - 0.11 * peek, targetZOffsetL: depth,
    headX: .24 * cover - .075 * reveal,
    headY: .018 * tilt - .038 * w, headZ: .046 * tilt + .019 * w + .063 * reveal,
    bodyX: 0.032 * cover - 0.054 * reveal,
    bodyZ: 0.04 * tilt, upperY: 0.033 * reveal,
  };
});

// 先垂头思考，食指突然上挑，眼睛追着指尖看一眼再转回来。
const eureka = gesture(0.308, 0.764, (p, w, arc) => {
  const think = beat(p, 0, 0.16, 0.237, 0.411);
  const point = beat(p, 0.265, 0.443, 0.606, 0.832);
  const flick = beat(p, 0.337, 0.441, 0.441, 0.541);
  const glance = beat(p, 0.19, 0.392, 0.505, 0.714);
  const yes = beat(p, 0.535, 0.668, 0.679, 0.87);
  return {
    shoulderR: .026 * w + .043 * point,
    indexR: 1.43 * beat(p, .06, .222, .26, .406) + .48 * beat(p, .626, .79, .814, .943),
    middleR: -.39 * (w - point), ringR: -.28 * (w - point),
    pinkyR: -.18 * (w - point), thumbR: -.27 * (w - point) - .18 * flick,
    targetXOffset: -0.3 * arc - 0.25 * point,
    targetYOffset: -.37 * arc + .82 * point + .144 * flick - .14 * yes - .18 * think,
    targetZOffset: 0.16 * point - 0.09 * flick,
    headX: 0.17 * think - 0.112 * point + 0.123 * yes,
    headY: -0.234 * glance, headZ: 0.102 * think - 0.106 * point,
    bodyX: 0.055 * think - 0.044 * point + 0.035 * yes,
    bodyZ: -0.064 * point, upperY: -0.066 * glance,
  };
});

// 从两侧收拢到身前，掌心向上，先送出双手，身体再跟着前倾。
const offer = gesture(0.291, 0.731, (p, w, arc) => {
  const draw = beat(p, 0.138, 0.294, 0.334, 0.455);
  const send = beat(p, 0.307, 0.494, 0.63, 0.78);
  const bow = beat(p, 0.382, 0.559, 0.673, 0.901);
  const look = beat(p, 0.114, 0.278, 0.323, 0.548);
  const out = .91 * arc + .17 * draw + .034 * send;
  const up = -0.16 * arc + 0.32 * draw + 0.53 * send;
  const depth = -.032 * draw + .72 * send;
  // 收拢时托住星星，送出时食指先松开，小指还托着掌缘。
  const cup = lag => beat(p - lag, .088, .241, .331, .53) - .51 * beat(p - lag, .356, .516, .614, .784);
  return {
    shoulderR: .039 * send - .02 * draw, shoulderL: .033 * send - .024 * draw,
    indexR: .19 * cup(0), indexL: .19 * cup(.016),
    middleR: .22 * cup(.01), middleL: .22 * cup(.026),
    ringR: .26 * cup(.02), ringL: .26 * cup(.036),
    pinkyR: .34 * cup(.03), pinkyL: .34 * cup(.046),
    thumbR: .14 * cup(.02), thumbL: .14 * cup(.036),
    targetXOffset: -out, targetXOffsetL: out,
    targetYOffset: up + .056 * draw, targetYOffsetL: up - .043 * draw,
    targetZOffset: depth, targetZOffsetL: depth,
    bodyX: 0.145 * bow - 0.036 * draw,
    headX: 0.16 * look - 0.112 * bow,
    headZ: -0.087 * bow,
  };
});

// 视线和肩膀先后转向两边，左、右手各掂一下。
const puzzled = gesture(0.285, 0.753, (p, w, arc) => {
  const right = beat(p, 0.196, 0.33, 0.359, 0.535);
  const left = beat(p, 0.436, 0.587, 0.619, 0.785);
  const glance = beat(p, 0.066, 0.248, 0.324, 0.49) - beat(p, 0.371, 0.529, 0.592, 0.788);
  const shrug = beat(p, 0.578, 0.697, 0.704, 0.878);
  const out = 0.22 * w - 0.19 * shrug;
  const unfurl = (t, lag) => beat(t - lag, .205, .322, .362, .534) + .5 * beat(p - lag, .612, .711, .73, .839);
  return {
    shoulderR: .036 * w + .061 * right + .042 * shrug,
    shoulderL: .036 * w + .061 * left + .042 * shrug,
    indexR: -.18 * unfurl(p, 0), indexL: -.18 * unfurl(p - .25, 0),
    middleR: -.23 * unfurl(p, .011), middleL: -.23 * unfurl(p - .25, .011),
    ringR: -.23 * unfurl(p, .022), ringL: -.23 * unfurl(p - .25, .022),
    pinkyR: -.19 * unfurl(p, .033), pinkyL: -.19 * unfurl(p - .25, .033),
    thumbR: -.09 * right, thumbL: -.09 * left,
    targetXOffset: -out, targetXOffsetL: out,
    targetYOffset: -0.27 * arc + 0.56 * right + 0.25 * shrug,
    targetYOffsetL: -0.27 * arc + 0.56 * left + 0.25 * shrug,
    targetZOffset: 0.12 * right, targetZOffsetL: 0.12 * left,
    headY: -0.24 * glance, headX: 0.086 * w - 0.083 * shrug,
    headZ: 0.157 * right - 0.167 * left - 0.056 * shrug,
    bodyZ: 0.042 * (left - right), upperY: -0.074 * glance,
  };
});

export const GESTURE_PACK = [
  {
    id: "highFive", name: "隔空击掌", duration: 2200, emotion: "smile",
    line: "来，击个掌喵！", phase: 0.47, arms: "left", sampler: highFive,
    target: {
      L: { x: 3, y: 10.04, z: 1.93 },
      elbowDirL: { x: 0.15, y: -1, z: 0.3 },
      palm: { x: 0, y: 0, z: 1 }, finger: { x: .105, y: 1, z: .48 },
      handShape: "open",
    },
  },
  {
    id: "peekaboo", name: "躲猫猫", duration: 3600, emotion: "smile",
    line: "猜猜小菲藏哪儿啦？", phase: 0.47, arms: "both", sampler: peekaboo,
    target: {
      R: { x: -1.31, y: 11.35, z: 2.31 }, L: { x: 1.31, y: 11.35, z: 2.31 },
      elbowDirR: { x: -.25, y: -1, z: .24 }, elbowDirL: { x: .25, y: -1, z: .24 },
      // 略微偏转掌心，避免抬手时腕部插值跨过 180° 突然翻转。
      palmR: { x: .89, y: .09, z: -.78 }, palmL: { x: -.89, y: .09, z: -.78 },
      fingerR: { x: .184, y: 1, z: .344 }, fingerL: { x: -.184, y: 1, z: .344 },
      handShape: "open",
    },
  },
  {
    id: "eureka", name: "灵感来了", duration: 2700, emotion: "smile",
    line: "叮！想到好点子了喵！", phase: 0.49, arms: "right", sampler: eureka,
    target: {
      R: { x: -2.9, y: 9.94, z: 1.98 },
      elbowDirR: { x: -.34, y: -1, z: .44 },
      palm: { x: .48, y: 0, z: .85 }, finger: { x: -.13, y: 1, z: .36 },
      handShape: "point",
    },
  },
  {
    id: "offer", name: "请收下", duration: 3100, emotion: "blush",
    line: "把今天的好运送给你喵。", phase: 0.55, arms: "both", sampler: offer,
    target: {
      R: { x: -0.89, y: 8.78, z: 2.32 }, L: { x: 0.89, y: 8.78, z: 2.32 },
      elbowDirR: { x: -1.02, y: -1, z: 0.26 }, elbowDirL: { x: 1.02, y: -1, z: 0.26 },
      palmR: { x: .52, y: 1, z: .07 }, palmL: { x: -.52, y: 1, z: .07 },
      fingerR: { x: .54, y: .38, z: 1 }, fingerL: { x: -.54, y: .38, z: 1 },
      handShape: "hip",
    },
  },
  {
    id: "puzzled", name: "摊手疑问", duration: 3000, emotion: "omega",
    line: "咦？这下该怎么办喵？", phase: 0.59, arms: "both", sampler: puzzled,
    target: {
      R: { x: -3.32, y: 9.34, z: 1.86 }, L: { x: 3.32, y: 9.34, z: 1.86 },
      elbowDirR: { x: -.52, y: -1, z: .12 }, elbowDirL: { x: .52, y: -1, z: .12 },
      palmR: { x: .72, y: 1, z: .42 }, palmL: { x: -.72, y: 1, z: .42 },
      fingerR: { x: -.46, y: .61, z: .8 }, fingerL: { x: .46, y: .61, z: .8 },
      handShape: "relaxed",
    },
  },
];
