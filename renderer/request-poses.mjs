import { beat, gesture } from "./gesture-pack.mjs";

// 求摸头。先把手收在领口旁，再用右手食指指指耳侧，偏头低下额头。
// 只有手指做两次小提示，第二拍点得轻一点，头与肩慢半拍跟上。
const askPat = gesture(.265, .79, (p, w, arc) => {
  const point = beat(p, .18, .36, .66, .81);
  const tap = beat(p, .31, .397, .403, .492) + .72 * beat(p, .486, .56, .565, .661);
  const tip = beat(p, .124, .365, .534, .843);
  const bow = beat(p, .315, .541, .679, .932);
  const nest = beat(p, .123, .281, .63, .851);
  return {
    targetXOffset: -.18 * arc - .15 * point + .14 * tap,
    targetYOffset: -.42 * arc + .49 * point - .09 * tap,
    targetZOffset: .094 * point,
    targetXOffsetL: .69 * arc - .24 * nest,
    targetYOffsetL: -.28 * arc + .19 * nest,
    targetZOffsetL: .14 * nest,
    // 点耳朵时主要动食指和掌根，左肩放低，左手轻搭领口。
    shoulderR: .037 * w + .027 * point - .011 * tap,
    shoulderL: .018 * w + .013 * tip,
    indexR: 1.4 * (w - point) + .26 * tap, wristR: .218 * tap,
    middleR: -.22 * point, ringR: -.25 * point, pinkyR: -.16 * point,
    thumbL: .12 * nest, indexL: .2 * nest + .064 * tap, middleL: .23 * nest + .092 * tap,
    ringL: .29 * nest + .121 * tap, pinkyL: .4 * nest + .137 * tap,
    headX: -.138 * tip + .108 * bow, headZ: -.236 * tip + .066 * bow,
    headY: -.12 * w - .101 * point, bodyX: .107 * bow,
    bodyZ: -.046 * tip, upperY: .054 * point,
  };
});

// 掌心向上捧成小碗。先看看手里，再仰脸等回应，伸腕后由小指往食指收拢。
function cup(p, side) {
  const lift = beat(p, .224, .397, .442, .536) + .73 * beat(p, .504, .633, .653, .769);
  const curl = lag => beat(p - lag, .31, .425, .437, .546) + .82 * beat(p - lag, .568, .66, .676, .797);
  return {
    lift,
    fingers: {
      ["pinky" + side]: .58 * curl(0), ["ring" + side]: .51 * curl(.013),
      ["middle" + side]: .41 * curl(.025), ["index" + side]: .31 * curl(.036),
      ["thumb" + side]: .13 * curl(.042), ["wrist" + side]: .11 * lift,
    },
  };
}

const askFish = gesture(.252, .8, (p, w, arc) => {
  const right = cup(p, "R");
  const left = cup(p - .022, "L");
  const look = beat(p, .018, .202, .261, .442);
  const reach = beat(p, .238, .413, .662, .825);
  const tilt = beat(p, .36, .562, .693, .91);
  // 掌心朝上时小指会先扫到裙边。手臂刚离开身侧和即将放下时，先向外绕。
  const out = (1.12 + 2.58 * (1 - w) ** 2) * arc + .21 * (w - reach);
  const up = .25 * arc + .43 * reach;
  return {
    ...right.fingers, ...left.fingers,
    targetXOffset: -out, targetXOffsetL: out,
    targetYOffset: up + .365 * right.lift, targetYOffsetL: up + .365 * left.lift,
    targetZOffset: .43 * reach + .14 * right.lift,
    targetZOffsetL: .43 * reach + .14 * left.lift,
    shoulderR: .028 * w + .027 * right.lift, shoulderL: .028 * w + .027 * left.lift,
    headX: .196 * look - .157 * reach + .036 * left.lift,
    headZ: -.058 * look + .161 * tilt, headY: .045 * tilt,
    bodyX: .042 * look + .082 * reach, bodyZ: .038 * tilt,
  };
});

// 回应时双手从软拳向两侧绽开，先抬右肩再抬左肩，眨眼只占欢呼的一拍。
function bloom(p, side, w) {
  const relax = lag => w - beat(p - lag, .142, .323, .61, .79);
  return {
    ["index" + side]: 1.65 * relax(0), ["middle" + side]: 1.8 * relax(.016),
    ["ring" + side]: 1.98 * relax(.032), ["pinky" + side]: 2.1 * relax(.048),
    ["thumb" + side]: .87 * relax(.026),
  };
}

const careJoy = gesture(.227, .735, (p, w, arc) => {
  const prep = beat(p, 0, .143, .161, .323);
  const cheer = beat(p, .127, .344, .615, .826);
  const right = beat(p, .16, .326, .347, .533);
  const left = beat(p, .354, .526, .547, .732);
  const sway = right - left;
  const settle = beat(p, .541, .695, .699, .87);
  const out = .21 * arc + .43 * cheer;
  return {
    ...bloom(p, "R", w), ...bloom(p - .027, "L", w),
    targetXOffset: -out, targetXOffsetL: out,
    targetYOffset: -.46 * arc + .64 * cheer + .32 * right,
    targetYOffsetL: -.46 * arc + .64 * cheer + .32 * left,
    targetZOffset: .21 * right, targetZOffsetL: .21 * left,
    shoulderR: .036 * w + .039 * right, shoulderL: .036 * w + .039 * left,
    wristR: -.12 * right + .035 * left, wristL: .12 * left - .035 * right,
    headX: .109 * prep - .073 * cheer + .122 * settle,
    headZ: .151 * cheer + .064 * sway - .079 * settle, headY: -.07 * sway,
    bodyX: .074 * prep - .056 * cheer + .038 * settle, bodyZ: -.072 * sway,
    wink: beat(p, .34, .408, .462, .55),
  };
});

export const REQUEST_POSES = [
  {
    id: "askPat", name: "求摸摸", duration: 3600, phase: .49, emotion: "blush",
    line: "可以摸摸小菲的头吗？", arms: "both", sampler: askPat,
    target: {
      R: { x: -2.67, y: 10.49, z: 2.03 }, L: { x: 1.56, y: 9.42, z: 2.24 },
      elbowDirR: { x: -.36, y: -1, z: .49 }, elbowDirL: { x: .34, y: -1, z: .27 },
      palmR: { x: .84, y: 0, z: .55 }, palmL: { x: -.94, y: 0, z: -.34 },
      fingerR: m => ({ x: .097 + (m.wristR || 0), y: 1, z: .51 }),
      fingerL: { x: -.44, y: 1, z: .94 },
      handShapeR: "point", handShapeL: "relaxed",
    },
  },
  {
    id: "askFish", name: "捧手讨鱼干", duration: 3800, phase: .44, emotion: "omega",
    line: "小鱼干，分我一条好不好？", arms: "both", sampler: askFish,
    target: {
      R: { x: -.87, y: 8.91, z: 2.41 }, L: { x: .87, y: 8.91, z: 2.41 },
      // 先垂肘，再随前臂收拢两掌。掌心略微相对，避免腕关节朝小指侧折。
      elbowDirR: { x: -.46, y: -1, z: .26 }, elbowDirL: { x: .46, y: -1, z: .26 },
      palmR: { x: .64, y: 1, z: .12 }, palmL: { x: -.64, y: 1, z: .12 },
      fingerR: m => ({ x: .49 * m.weight, y: .32 + (m.wristR || 0), z: 1 }),
      fingerL: m => ({ x: -.49 * m.weight, y: .32 + (m.wristL || 0), z: 1 }),
      handShape: "hip",
    },
  },
  {
    id: "careJoy", name: "开心欢呼", duration: 2600, phase: .44, emotion: "smile",
    line: "嘿嘿，最喜欢你啦！", arms: "both", sampler: careJoy,
    target: {
      R: { x: -2.61, y: 9.77, z: 2.05 }, L: { x: 2.61, y: 9.77, z: 2.05 },
      elbowDirR: { x: -.28, y: -1, z: .59 }, elbowDirL: { x: .28, y: -1, z: .59 },
      palm: { x: 0, y: 0, z: 1 },
      fingerR: m => ({ x: -.275 + (m.wristR || 0), y: 1, z: .33 }),
      fingerL: m => ({ x: .275 + (m.wristL || 0), y: 1, z: .33 }),
      handShape: "fan",
    },
  },
];
