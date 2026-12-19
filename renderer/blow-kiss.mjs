import { beat, gesture } from "./gesture-pack.mjs";

// 指尖先靠近唇边，摊开掌心轻轻送出去。手肘先放松，视线和指尖稍晚回位。
const blowKiss = gesture(.271, .738, (p, w, arc) => {
  const draw = beat(p, .095, .269, .36, .548);
  const kissPout = beat(p, .179, .29, .39, .529);
  const send = beat(p, .38, .556, .622, .841);
  const turn = beat(p, .368, .556, .618, .831);
  const flick = beat(p, .453, .543, .557, .69);
  const tilt = beat(p, .394, .586, .674, .926);
  const settle = beat(p, .633, .76, .776, .933);
  const unfold = lag => beat(p - lag, .371, .53, .63, .79);
  const fold = beat(p, .021, .169, .184, .291) + beat(p, .65, .755, .79, .991);
  return {
    kissPout, turn, flick, settle,
    wink: beat(p, .509, .573, .631, .708),
    targetXOffset: -.99 * arc - .89 * send - .6 * settle,
    targetYOffset: -.58 * arc - .211 * send + .165 * flick - .41 * settle,
    targetZOffset: .12 * arc + .647 * send,
    shoulderR: .038 * w + .02 * draw + .02 * flick,
    shoulderL: -.019 * tilt,
    indexR: .21 * fold - .16 * draw - .235 * unfold(0),
    middleR: .28 * fold - .22 * draw - .29 * unfold(.014),
    ringR: .35 * fold - .18 * draw - .317 * unfold(.028),
    pinkyR: .39 * fold - .11 * draw - .338 * unfold(.042),
    thumbR: .082 * draw + .104 * fold - .08 * unfold(.023),
    headX: .091 * draw - .089 * tilt,
    headY: -.082 * draw - .132 * send + .06 * tilt,
    headZ: .058 * draw - .189 * tilt,
    bodyX: .042 * draw + .083 * send - .018 * tilt,
    bodyZ: -.047 * tilt + .024 * draw, upperY: .069 * send,
  };
});

export default {
  id: "blowKiss", name: "飞吻", duration: 3650, phase: .614, arms: "right", emotion: "smile",
  line: "啾～飞过去啦，接住喵！", sampler: blowKiss,
  target: {
    R: { x: -.863, y: 10.47, z: 2.52 },
    elbowDirR: { x: -.56, y: -1, z: .28 },
    palmR: ({ turn = 0 }) => ({ x: .75 - .21 * turn, y: .3 + .7 * turn, z: -1 + 1.06 * turn }),
    fingerR: ({ turn = 0, flick = 0, settle = 0 }) => ({
      x: .68 - .49 * turn - .245 * settle, y: .79 - .315 * turn + .089 * flick,
      z: .13 + .87 * turn + .4 * settle,
    }),
    handShape: "relaxed",
  },
};
