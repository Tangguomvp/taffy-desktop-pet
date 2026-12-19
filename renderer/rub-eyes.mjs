import { beat, gesture } from "./gesture-pack.mjs";

// 先困得偏下头，再用松松蜷着的右爪沿眼下画两个小椭圆。第二下更轻。
const rubEyes = gesture(.275, .717, (p, w, arc) => {
  const droop = beat(p, .026, .292, .656, .934);
  const rest = beat(p, .199, .326, .655, .785);
  const rub = beat(p, .312, .395, .399, .495) + .74 * beat(p, .489, .563, .57, .672);
  const lift = beat(p, .332, .441, .45, .527) + .72 * beat(p, .515, .605, .61, .695);
  const wake = beat(p, .657, .818, .839, .994);
  const sleepy = .57 * beat(p, .028, .155, .21, .346);
  const shut = beat(p, .174, .277, .718, .803);
  const flex = lag => beat(p - lag, .112, .239, .674, .862);
  return {
    targetXOffset: -.55 * arc - .26 * (w - rest) + .254 * rub,
    targetYOffset: -.49 * arc - .49 * (w - rest) + .117 * lift,
    // 越往鼻梁方向揉，越要顺着脸颊的弧度往前让，给指节留出位置。
    targetZOffset: .12 * arc + .08 * (w - rest) + .101 * rub,
    shoulderR: .032 * w + .012 * lift, shoulderL: -.022 * droop,
    headX: .237 * droop + .021 * rub - .054 * wake,
    headY: -.038 * droop, headZ: .164 * droop - .023 * lift - .046 * wake,
    bodyX: .042 * droop - .021 * wake, bodyZ: .031 * droop,
    eyeClose: shut + (1 - shut) * sleepy + .91 * beat(p, .835, .876, .882, .925),
    wristR: .101 * rub - .06 * lift,
    thumbR: .68 * flex(.034) + .052 * rub, indexR: 1.44 * flex(.027) + .147 * rub,
    middleR: 1.46 * flex(.018) + .173 * rub, ringR: 1.49 * flex(.009) + .15 * rub,
    pinkyR: 1.52 * flex(0) + .123 * rub,
  };
});

export default {
  id: "rubEyes", name: "揉眼睛", duration: 4220, phase: .414, emotion: "smile",
  line: "唔……小菲才没有打瞌睡喵。", arms: "right", sampler: rubEyes,
  target: {
    R: { x: -1.77, y: 11.06, z: 2.31 },
    elbowDirR: { x: -.32, y: -1, z: .355 },
    palmR: { x: .52, y: -.13, z: .89 },
    fingerR: m => ({ x: .21 + (m.wristR || 0), y: 1, z: .155 }),
    handShape: "relaxed",
  },
};
