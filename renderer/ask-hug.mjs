import { beat, gesture } from "./gesture-pack.mjs";

// 先轻轻蜷在胸口，沿弧线展开，再把双手往身前送。回勾时由小指带动，拇指最后收。
function invite(t, side, arc) {
  const tuck = beat(t, .082, .194, .218, .37);
  const open = beat(t, .213, .434, .73, .861);
  const reach = beat(t, .344, .505, .699, .837);
  const draw = beat(t, .54, .658, .682, .781);
  const lift = beat(t, .225, .364, .375, .478);
  const fingers = {};
  for (const [i, finger] of ["index", "middle", "ring", "pinky"].entries()) {
    const unfold = beat(t - i * .014, .22, .372, .735, .862);
    const curl = beat(t + i * .012, .581, .69, .702, .788);
    fingers[finger + side] = (.48 + .095 * i) * (1 - unfold) + (.54 + .152 * i) * curl;
  }
  fingers["thumb" + side] = .29 * (1 - open) + .16 * beat(t, .626, .714, .72, .797);
  return {
    out: .99 * arc - .18 * tuck + 2.09 * open - .174 * reach - .294 * draw,
    up: -.21 * arc + .142 * tuck + .68 * open + .279 * lift - .088 * reach + .202 * draw,
    front: .23 * open + .294 * reach + .117 * draw,
    shoulder: .024 * tuck + .049 * open + .021 * lift - .022 * draw,
    wrist: open - .22 * draw,
    fingers,
  };
}

const askHug = gesture(.196, .839, (p, w, arc) => {
  const r = invite(p, "R", arc), l = invite(p - .017, "L", arc);
  const prep = beat(p, .036, .178, .20, .36);
  const lean = beat(p, .336, .522, .70, .89);
  const tilt = beat(p, .24, .452, .539, .717);
  const nod = beat(p, .562, .694, .716, .87);
  const sway = .042 * tilt - .047 * nod;
  return {
    ...r.fingers, ...l.fingers,
    targetXOffset: -r.out, targetXOffsetL: l.out,
    targetYOffset: r.up, targetYOffsetL: l.up,
    targetZOffset: r.front, targetZOffsetL: l.front,
    shoulderR: r.shoulder, shoulderL: l.shoulder,
    wristR: r.wrist, wristL: l.wrist,
    headX: .118 * prep - .109 * lean + .061 * nod,
    headY: .045 * tilt - .052 * nod, headZ: -.166 * tilt + .112 * nod,
    bodyX: -.036 * prep + .096 * lean + .043 * nod,
    bodyZ: sway, upperY: -.52 * sway,
    wink: beat(p, .637, .68, .705, .764),
  };
});

// 张开时掌心朝斜前方，收回时掌心相对。腕部跟着前臂转，肘部始终留有余量。
const palm = (sign, t) => ({ x: sign, y: .19, z: -.47 + 1.21 * t });
const finger = (sign, t) => ({ x: sign * (.51 - .95 * t), y: .77 - .102 * t, z: .68 + .22 * t });

export default {
  id: "askHug", name: "求抱抱", duration: 4600, phase: .49, arms: "both",
  emotion: "smile", line: "想要抱抱，张开手时点点我呀～", sampler: askHug,
  target: {
    R: { x: -1.397, y: 9.24, z: 2.31 }, L: { x: 1.397, y: 9.24, z: 2.31 },
    elbowDirR: { x: -.55, y: -1, z: .34 }, elbowDirL: { x: .55, y: -1, z: .34 },
    palmR: m => palm(1, m.wristR || 0), palmL: m => palm(-1, m.wristL || 0),
    fingerR: m => finger(1, m.wristR || 0), fingerL: m => finger(-1, m.wristL || 0),
    handShape: "open",
  },
};
