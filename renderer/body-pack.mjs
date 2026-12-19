import { bodyRestPose, getLegRig, phaseEnvelope } from "./motion.mjs";

const { sin, cos, PI } = Math;

// 四个时刻分别是启动、到位、离开、回正。头、手、重心可以错开几帧。
function cue(p, start, arrive, leave, end) {
  const span = end - start;
  return phaseEnvelope((p - start) / span, (arrive - start) / span, (leave - start) / span);
}

// 相对自然手的弯曲增量。收拢时小指先走，舒展时食指先走。
function curlHand(pose, side, bend, lead = 0) {
  pose["thumb" + side] = .32 * bend;
  pose["index" + side] = .55 * bend - .5 * lead;
  pose["middle" + side] = .78 * bend;
  pose["ring" + side] = .94 * bend + .53 * lead;
  pose["pinky" + side] = bend + lead;
}

// 按屈膝角反求髋角，让支撑脚踝保持在髋关节下方。侧移时双脚向反方向倾斜，
// 脚踝再抵消髋部旋转。1883 的膝和脚踝相对父骨还有少量前后偏移。
function stand(pose, bend, shift = 0) {
  const { upper, lower } = getLegRig();
  const hip = Math.atan2(lower * sin(bend), upper + lower * cos(bend));
  const shin = hip - bend;
  const lean = -Math.asin(shift / (upper + lower * cos(bend)));
  pose.centerX = shift;
  pose.centerY = upper * (cos(hip) - 1) + lower * (cos(shin) - 1)
    - .019 * sin(hip) + .236 * sin(shin) - (upper + lower) * (1 - cos(lean));
  pose.legR = pose.legL = hip;
  pose.kneeR = pose.kneeL = -bend;
  pose.footR = pose.footL = -shin;
  pose.legRZ = pose.legLZ = lean;
  pose.footRZ = pose.footLZ = -lean;
}

function balance(pose, p) {
  const shift = cue(p, .035, .26, .78, 1);
  const spread = cue(p, 0, .27, .73, .99);
  const lift = cue(p, .17, .39, .68, .84);
  const wobble = sin(PI * 6 * p) * lift;
  stand(pose, .24 * shift - .12 * lift, -.44 * shift);
  pose.legL += .16 * lift;
  pose.kneeL -= (1.08 + .046 * sin(PI * 4 * p)) * lift;
  pose.legLZ += .22 * lift;
  pose.footL += .54 * lift;
  // 支撑侧手臂先平举，另一只手稍后追上。失衡时先调整肘，再舒展指尖。
  const lead = cue(p, .01, .19, .21, .33) - cue(p, .68, .79, .81, .95);
  const follow = sin(PI * 6 * p - .66) * lift;
  pose.armOpen = .656 * spread;
  pose.armYR = .33 * spread + .05 * follow;
  pose.armYL = -.34 * spread + .05 * follow;
  pose.armZR = .065 * wobble - .105 * lead;
  pose.armZL = .065 * wobble - .085 * lead;
  pose.shoulderR = .018 * wobble;
  pose.shoulderL = -.018 * wobble;
  pose.elbowR = .17 * spread + .095 * follow;
  pose.elbowL = .17 * spread - .095 * follow;
  pose.handW = spread;
  const reach = -.31 * cue(p, .125, .32, .7, .92);
  curlHand(pose, "R", reach + .065 * follow, .065 * lead);
  curlHand(pose, "L", reach - .065 * follow, .065 * lead);
  pose.wink = cue(p, .349, .405, .445, .523);
  pose.bodyX = .15 * lift;
  pose.bodyZ = .131 * shift + .037 * wobble;
  pose.headX = -.10 * lift;
  pose.headY = -.12 * shift;
  pose.headZ = -.12 * shift - .05 * sin(PI * 6 * p - .5) * lift;
}

function curtsy(pose, p) {
  // 先后撤左脚，再屈膝。双臂沿裙侧打开，给蓬裙留出活动空间。
  const arms = cue(p, 0, .29, .68, 1);
  const step = cue(p, .06, .33, .70, .94);
  const dip = cue(p, .20, .47, .57, .81);
  const bow = cue(p, .25, .50, .60, .87);
  stand(pose, .11 * step + .61 * dip, -.29 * step);
  pose.legL += .29 * step - .47 * dip;
  pose.kneeL -= .94 * step - .73 * dip;
  pose.legLZ -= .106 * step;
  // 后撤和回收时先把脚尖抬离地面，再落到身后。
  pose.footL += .21 * step - .47 * dip + .42 * step * (1 - step);
  // 行礼时双手轻轻拈起裙侧，抬头后再依次松手。
  const lift = cue(p, .14, .415, .61, .91);
  pose.armZR = -.19 * arms - .064 * lift;
  pose.armZL = .225 * arms + .015 * lift;
  pose.armR = -.06 * arms - .06 * lift;
  pose.armL = -.085 * arms - .035 * lift;
  pose.elbowR = .12 * arms + .19 * lift;
  pose.elbowL = .14 * arms + .18 * bow;
  pose.shoulderR = .032 * arms - .049 * bow;
  pose.shoulderL = .025 * arms - .048 * bow;
  pose.handW = arms;
  for (const side of ["R", "L"]) {
    const t = side === "R" ? p : p - .031;
    const grip = cue(t, .17, .343, .68, .828);
    curlHand(pose, side, .24 * grip - .08 * arms);
    pose["index" + side] += .42 * grip;
    pose["thumb" + side] += .43 * cue(t, .21, .369, .654, .8);
  }
  pose.smileEyes = .82 * cue(p, .398, .478, .574, .702);
  pose.bodyX = .16 * dip;
  pose.upperY = .15 * step;
  pose.headY = -.11 * step;
  pose.headX = .16 * bow;
  pose.headZ = -.08 * bow;
}

function shuffle(pose, p) {
  // 四次斜踢，离地前先换重心，脚收回来后再换下一边。
  const w = phaseEnvelope(p, .12, .87);
  const beat = 4 * PI * p;
  const weight = sin(beat) * w;
  const tap = sin(beat - .18);
  const right = Math.max(0, tap) ** 2 * w;
  const left = Math.max(0, -tap) ** 2 * w;
  stand(pose, (.32 - .22 * tap ** 2) * w, .245 * weight);
  for (const side of ["R", "L"]) {
    const lift = side === "R" ? right : left;
    const sign = side === "R" ? -1 : 1;
    pose["leg" + side] += (.36 + .09 * sin(2 * beat - .3)) * lift;
    pose["knee" + side] -= (.70 + .14 * sin(2 * beat - .3)) * lift;
    pose["foot" + side] += (.37 + .07 * lift) * lift;
    pose["leg" + side + "Z"] += sign * .23 * lift ** 1.45;
    pose["foot" + side + "Z"] -= sign * .135 * lift;
  }
  // 胯、肩、肘错半拍，前摆时轻轻握起手指，后摆时松开。
  const swing = sin(beat - .24) * w;
  const fold = sin(beat - .52) * w;
  pose.armR = .308 * swing;
  pose.armL = -.308 * swing;
  pose.armYR = .15 * w + .04 * swing;
  pose.armYL = -.15 * w + .04 * swing;
  pose.shoulderR = .029 * (w - swing);
  pose.shoulderL = .029 * (w + swing);
  pose.elbowR = .275 * w - .224 * fold;
  pose.elbowL = .275 * w + .224 * fold;
  pose.handW = w;
  const loose = sin(beat - .77) * w;
  const grip = cos(beat - .77) * w;
  curlHand(pose, "R", .18 * w - .38 * loose, -.073 * grip);
  curlHand(pose, "L", .18 * w + .38 * loose, .073 * grip);
  pose.armOpen = .16 * w;
  pose.upperY = -.14 * weight;
  pose.bodyX = .042 * w;
  pose.bodyZ = -.075 * sin(beat - .15) * w;
  pose.headY = .095 * sin(beat - .44) * w;
  pose.headZ = .09 * sin(beat - .58) * w;
  pose.headX = .038 * cos(2 * beat - .44) * w;
}

const sneezeHands = {
  R: { x: -1.08, y: 10.86, z: 2.34 },
  L: { x: 1.08, y: 10.86, z: 2.34 },
  elbowDirR: { x: -.37, y: -1, z: .2 },
  elbowDirL: { x: .37, y: -1, z: .2 },
  palmR: { x: 1.14, y: -.3, z: -.89 },
  palmL: { x: -1.14, y: -.3, z: -.89 },
  fingerR: { x: .74, y: .97, z: .21 },
  fingerL: { x: -.74, y: .97, z: .21 },
  handShape: "relaxed",
};

function sneeze(pose, p) {
  const inhale = cue(p, 0, .329, .353, .493);
  const hit = cue(p, .39, .493, .505, .70);
  const duck = cue(p, .415, .51, .535, .71);
  const recover = cue(p, .56, .70, .72, .86);
  const hands = cue(p, .083, .394, .624, .976);
  const cup = cue(p, .30, .465, .54, .744);
  stand(pose, .08 * inhale + .44 * duck);
  pose.bodyX = -.05 * inhale + .24 * hit - .043 * recover;
  pose.headX = -.17 * inhale + .19 * duck - .055 * recover;
  pose.headZ = -.07 * cue(p, .54, .74, .80, 1);
  pose.eyeClose = cue(p, .335, .451, .573, .724);
  pose.shoulderR = pose.shoulderL = .061 * inhale + .031 * hit;
  pose.handW = hands;
  const close = .052 * hit - .018 * inhale + .015 * cup - 1.84 * hands * (1 - hands);
  pose.handDX = .08 * hands + close;
  pose.handDXL = .08 * hands - close;
  // 前倾时手腕随上半身转得比嘴更快，先将手掌托高，喷嚏过后慢半拍再放下。
  pose.handDY = .075 * inhale + .31 * cup;
  pose.handDZ = .155 * hit;
  const fold = cue(p, .08, .215, .24, .392) + cue(p, .62, .79, .81, 1);
  curlHand(pose, "R", .31 * fold + .066 * cup, .058 * fold);
  curlHand(pose, "L", .27 * fold + .066 * cup, .065 * fold);
}

const grooveHands = {
  R: { x: -3.11, y: 11.18, z: 2.04 },
  L: { x: 2.17, y: 8.25, z: 1.79 },
  elbowDirL: { x: 1.6, y: -.68, z: -.3 },
  // 掌心斜向下，右手划过中线时手腕不用翻到极限。
  palmR: { x: .24, y: -.97, z: -.13 },
  palmL: { x: -.65, y: 0, z: -.76 },
  fingerR: ({ handAngleR = 0 }) => ({ x: -cos(handAngleR), y: sin(handAngleR), z: .56 + .16 * handAngleR }),
  fingerL: { x: -.78, y: -.39, z: .47 },
  handShapeR: "point",
  handShapeL: "hip",
};

function groove(pose, p) {
  // 三次指向斜上方，回拍时食指划向胸前，左手一直搭在腰侧。
  const w = phaseEnvelope(p, .16, .83);
  const beat = (p - .205) * PI * 7;
  const pulse = (1 - cos(beat)) / 2;
  const sweep = pulse * w;
  const sway = cos(beat + .28) * w;
  stand(pose, .15 * w + .29 * sweep, -.23 * sway);
  pose.upperY = -.16 * sway;
  pose.bodyZ = .093 * sway;
  pose.bodyX = .07 * sweep;
  pose.headX = -.08 * cos(beat - .29) * w;
  pose.headZ = -.075 * cos(beat - .47) * w;
  pose.headY = .09 * sin(beat - .4) * w;
  pose.handW = w;
  pose.handDX = 1.71 * sweep + .085 * sin(beat) * w;
  pose.handDXL = 2 * w * (1 - w);
  pose.handDY = -2.46 * sweep;
  pose.handDZ = .44 * sweep + .082 * sin(beat - .12) * w;
  pose.handDYL = pose.handDZL = 0;
  pose.handAngleR = 1.04 * w + 2.47 * sweep;
  pose.shoulderR = .025 * w + .029 * cos(beat + .3) * w;
  pose.shoulderL = .019 * sweep;
  // 向下划弧时指节先放松，手腕回到高位前再把食指点直。
  const release = .5 * (1 - cos(beat - .31)) * w;
  pose.indexR = .225 * release;
  pose.middleR = -.28 * release;
  pose.ringR = -.32 * release;
  pose.pinkyR = -.35 * release;
  pose.thumbR = -.25 * release;
  curlHand(pose, "L", .074 * sway);
}

function body(draw) {
  return progress => {
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    const pose = { ...bodyRestPose(), footRZ: 0, footLZ: 0, ground: phaseEnvelope(p, .115, .89) };
    draw(pose, p);
    return pose;
  };
}

export const BODY_PACK = [
  { id: "balance", name: "单脚小飞机", duration: 3550, emotion: "smile", phase: .43,
    line: "左摇右晃，稳住了喵！", sampler: body(balance) },
  { id: "curtsy", name: "屈膝行礼", duration: 2900, emotion: "smile", phase: .52,
    line: "欢迎光临，今天想喝点什么喵？", sampler: body(curtsy) },
  { id: "shuffle", name: "左右踢踏步", duration: 3250, emotion: "smile", phase: .395,
    line: "哒哒、哒哒，跟上节拍喵！", sampler: body(shuffle) },
  { id: "sneeze", name: "打喷嚏", duration: 2350, emotion: "smile", phase: .51,
    line: "阿、阿嚏……谁在想塔菲喵？", hands: sneezeHands, sampler: body(sneeze) },
  { id: "groove", name: "迪斯科指天舞", duration: 4250, emotion: "star", phase: .49,
    line: "聚光灯，往这里打喵！", hands: grooveHands, sampler: body(groove) },
];
