import { beat, gesture } from "./gesture-pack.mjs";

// 每根指头的值是相对基础手型的附加弯曲量（弧度）。按动作时间错开几帧，
// 同一拍里先有手腕前伸，再由小指带着其他手指往掌心收。
const pawReach = t => beat(t, .154, .26, .30, .417) + beat(t, .434, .54, .58, .697);
const pawDelay = .136;
function paw(p, delay, side, w) {
  const t = p - delay;
  const grab = (lag) => beat(t - lag, .247, .32, .352, .452)
    + beat(t - lag, .527, .60, .632, .732);
  const reach = pawReach(t);
  // 手腕先画上弧再向下挠，第二拍再高一点。卷指时腕部已经开始下落。
  const lift = .48 * beat(t, .137, .238, .259, .364)
    + .56 * beat(t, .417, .518, .539, .644);
  const curl = grab(.017);
  const settle = grab(.046);
  const fingers = {};
  for (const [i, name] of ["pinky", "ring", "middle", "index"].entries()) {
    fingers[name + side] = (-.68 - .019 * i) * w + (1.49 + .033 * i) * grab(.0105 * i);
  }
  fingers["thumb" + side] = .36 * settle - .12 * reach;
  return { reach, lift, curl, settle, fingers };
}

const kittenPaws = gesture(.214, .786, (p, w, arc) => {
  const r = paw(p, 0, "R", w);
  const l = paw(p, pawDelay, "L", w);
  const sway = r.reach - l.reach;
  const follow = pawReach(p - .024) - pawReach(p - .024 - pawDelay);
  return {
    ...r.fingers, ...l.fingers,
    shoulderR: .046 * w + .03 * pawReach(p + .02), shoulderL: .046 * w + .03 * pawReach(p - pawDelay + .02),
    targetXOffset: -.43 * arc + .21 * r.reach, targetXOffsetL: .43 * arc - .21 * l.reach,
    targetYOffset: -.38 * arc + r.lift - .30 * r.curl - .07 * r.settle,
    targetYOffsetL: -.38 * arc + l.lift - .30 * l.curl - .07 * l.settle,
    targetZOffset: .46 * r.reach, targetZOffsetL: .46 * l.reach,
    wristR: .38 * r.curl - .04 * r.reach, wristL: .38 * l.curl - .04 * l.reach,
    headX: .054 * (r.settle + l.settle), headY: -.17 * follow - .04 * w, headZ: .086 * (r.settle - l.settle),
    upperY: .072 * sway, bodyZ: .059 * sway, bodyX: .063 * w,
  };
});

// 先扬起小指展示约定，再把手送到面前，勾两下小指。
const pinkyPromise = gesture(.25, .779, (p, w, arc) => {
  const send = beat(p, .264, .424, .673, .808);
  const hook = beat(p, .402, .474, .485, .556) + .84 * beat(p, .554, .623, .648, .744);
  const nod = beat(p, .558, .675, .688, .869);
  const show = beat(p, .133, .283, .741, .855);
  const squeeze = beat(p, .435, .502, .51, .583) + .77 * beat(p, .591, .659, .673, .78);
  return {
    shoulderL: .055 * w + .029 * send - .01 * squeeze,
    targetXOffsetL: .32 * arc - .55 * send,
    targetYOffsetL: -.34 * arc + .24 * send - .115 * hook,
    targetZOffsetL: .89 * send - .105 * squeeze,
    // 指根先卷起，再竖起小指。对方拉钩时，腕和其余手指稍后收紧、退让。
    indexL: -.54 * (w - beat(p, .122, .246, .754, .867)) - .14 * w - .14 * send + .14 * squeeze,
    middleL: -.63 * (w - beat(p, .135, .258, .741, .854)) - .24 * w - .10 * send + .10 * squeeze,
    ringL: -.73 * (w - beat(p, .148, .27, .728, .841)) - .11 * w - .16 * send + .17 * squeeze,
    pinkyL: 1.17 * (w - show) + .69 * hook, thumbL: -.29 * w + .13 * squeeze,
    wristL: .27 * send + .132 * hook,
    headX: -.074 * send + .157 * nod, headY: .243 * w - .093 * send,
    headZ: -.077 * w - .058 * nod, bodyX: .064 * send, upperY: -.083 * send,
  };
});

// 从拇指侧逐节展开，第二次闪烁比第一次更轻。左手晚半拍接住波浪。
function ripple(p, delay, side, w) {
  const t = p - delay;
  const fingers = {};
  for (const [i, name] of ["thumb", "index", "middle", "ring", "pinky"].entries()) {
    const u = t - i * .019;
    const closed = w * (1 - beat(u, .141, .249, .678, .808));
    const roll = beat(u, .278, .343, .353, .421) + .82 * beat(u, .467, .537, .545, .617);
    fingers[name + side] = (name === "thumb" ? .43 : 1) * (1.64 * closed + 1.47 * roll);
  }
  return fingers;
}

// 手掌从领口两侧向外划弧。手肘带动手腕，向上挑的那只手也往镜头方向靠近。
const twinkle = gesture(.25, .799, (p, w, arc) => {
  const bloom = t => beat(t, .116, .328, .658, .844);
  const flash = t => beat(t, .219, .32, .339, .466) + .87 * beat(t, .437, .525, .55, .665);
  const right = flash(p), left = flash(p - .094);
  const lead = right - left;
  const follow = flash(p - .025) - flash(p - .119);
  const r = bloom(p), l = bloom(p - .066);
  const out = side => -.58 * w + .95 * side;
  const up = -.39 * arc + .18 * beat(p, .18, .354, .636, .85);
  const gaze = beat(p, .088, .234, .287, .459) - beat(p, .331, .514, .62, .818);
  return {
    ...ripple(p, 0, "R", w), ...ripple(p, .071, "L", w),
    shoulderR: .047 * w + .039 * right, shoulderL: .047 * w + .039 * left,
    targetXOffset: -out(r) + .17 * right, targetXOffsetL: out(l) - .17 * left,
    targetYOffset: up + .34 * r + .58 * right - .21 * left,
    targetYOffsetL: up + .34 * l + .58 * left - .21 * right,
    targetZOffset: .23 * right - .13 * left, targetZOffsetL: .23 * left - .13 * right,
    wristR: .14 * follow, wristL: .14 * follow,
    bodyX: -.029 * (right + left), bodyZ: .025 * lead, upperY: .057 * lead,
    headY: -.157 * gaze, headX: -.043 * (r + l), headZ: .085 * gaze - .046 * follow,
  };
});

export const CUTE_GESTURES = [
  {
    id: "kittenPaws", name: "喵喵挠", duration: 3750, emotion: "omega",
    line: "喵呜！小爪子出击！", phase: .34, arms: "both", sampler: kittenPaws,
    target: {
      R: { x: -2.41, y: 10.34, z: 2.19 }, L: { x: 2.41, y: 10.34, z: 2.19 },
      elbowDirR: { x: -.09, y: -1, z: .25 }, elbowDirL: { x: .09, y: -1, z: .25 },
      palmR: { x: .35, y: 0, z: 1 }, palmL: { x: -.35, y: 0, z: 1 },
      fingerR: m => ({ x: -.075, y: 1, z: .37 + (m.wristR || 0) }),
      fingerL: m => ({ x: .075, y: 1, z: .37 + (m.wristL || 0) }),
      handShape: "kitten",
    },
  },
  {
    id: "pinkyPromise", name: "拉钩约定", duration: 3250, emotion: "smile",
    line: "拉钩说好啦，不许反悔喵。", phase: .40, arms: "left", sampler: pinkyPromise,
    target: {
      L: { x: 2.91, y: 10.12, z: 2.03 },
      elbowDirL: { x: .20, y: -1, z: .3 },
      palm: { x: .4, y: 0, z: .91 },
      fingerL: m => ({ x: .066 - .156 * (m.targetZOffsetL || 0), y: 1, z: .42 + (m.wristL || 0) }),
      handShape: "promise",
    },
  },
  {
    id: "twinkle", name: "指尖星光", duration: 3950, emotion: "star",
    line: "一闪一闪，星星落在指尖啦！", phase: .61, arms: "both", sampler: twinkle,
    target: {
      R: { x: -3.03, y: 9.63, z: 1.94 }, L: { x: 3.03, y: 9.63, z: 1.94 },
      elbowDirR: { x: -.22, y: -1, z: .35 }, elbowDirL: { x: .22, y: -1, z: .35 },
      palm: { x: 0, y: 0, z: 1 },
      fingerR: m => ({ x: -.32 + (m.wristR || 0), y: 1, z: .25 + .19 * (m.targetZOffset || 0) }),
      fingerL: m => ({ x: .32 + (m.wristL || 0), y: 1, z: .25 + .19 * (m.targetZOffsetL || 0) }),
      handShape: "fan",
    },
  },
];
