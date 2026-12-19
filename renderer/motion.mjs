// 动作曲线。所有离散动作都遵循同一套人体运动学：
//   预备(anticipation) → 主动作 → 跟随(follow-through) → 缓冲吸收(landing) → 回正
// 每个通道在 p=0 与 p=1 必须精确归零，否则动作之间会出现跳变。
const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));

const smootherstep = (value) => {
  const x = clamp01(value);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

// 加速：重力 / 爆发起跳用，位移集中在末段
const easeInCubic = (value) => {
  const x = clamp01(value);
  return x * x * x;
};

// 减速：冲击吸收 / 到位停顿用，位移集中在前段
const easeOutCubic = (value) => {
  const x = clamp01(value);
  return 1 - (1 - x) ** 3;
};

const easeInOutCubic = (value) => {
  const x = clamp01(value);
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
};

// 对梯形速度曲线的两头用三次缓动再积分，起转、匀速、刹停的加速度连续。
function turnFraction(value) {
  const x = clamp01(value), ramp = .28;
  const edge = t => ramp * t ** 3 * (1 - t * .5) / (1 - ramp);
  if (x < ramp) return edge(x / ramp);
  if (x > 1 - ramp) return 1 - edge((1 - x) / ramp);
  return (x - ramp * .5) / (1 - ramp);
}

// 预览、游乐屋、桌宠共用秒数。连转不重复蓄势与收势。
export function spinDuration(turns = 1) {
  return .68 + 1.26 * turns;
}

// 高斯冲击：触地瞬间最强，之后快速衰减，并带一次反向余震
const gauss = (x, mu, sigma) => Math.exp(-(((x - mu) / sigma) ** 2));

// 周期性关键帧曲线（Catmull-Rom，切线按区间宽度缩放）
function makeCurve(keys) {
  const pts = keys.slice().sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  const spanAt = (i) => {
    const a = pts[i][0];
    const b = pts[(i + 1) % n][0];
    return b > a ? b - a : b + 1 - a;
  };
  return (u) => {
    const x = ((u % 1) + 1) % 1;
    let seg = -1;
    for (let k = 0; k < n; k++) {
      let d = x - pts[k][0];
      if (d < 0) d += 1;
      if (d <= spanAt(k)) {
        seg = k;
        break;
      }
    }
    if (seg < 0) seg = n - 1;
    const width = spanAt(seg);
    let d = x - pts[seg][0];
    if (d < 0) d += 1;
    const t = width > 1e-6 ? Math.min(1, d / width) : 0;
    const v0 = pts[(seg - 1 + n) % n][1];
    const v1 = pts[seg][1];
    const v2 = pts[(seg + 1) % n][1];
    const v3 = pts[(seg + 2) % n][1];
    const m1 = ((v2 - v0) / 2) * width;
    const m2 = ((v3 - v1) / 2) * width;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * v1 +
      (t3 - 2 * t2 + t) * m1 +
      (-2 * t3 + 3 * t2) * v2 +
      (t3 - t2) * m2
    );
  };
}

// 腿长（模型单位）。真实值在绑定骨骼时由 pet.js 写入；缺省按常见 PMX 比例估。
const legRig = { upper: 3.5, lower: 3.5 };

export function setLegRig(upper, lower) {
  if (Number.isFinite(Number(upper)) && Number(upper) > 0.2) legRig.upper = Number(upper);
  if (Number.isFinite(Number(lower)) && Number(lower) > 0.2) legRig.lower = Number(lower);
}

export function getLegRig() {
  return { upper: legRig.upper, lower: legRig.lower };
}

// 让某条腿的脚底留在地面上、重心必须落到的高度（相对站直时，恒为负或 0）。
// center 骨骼与脚同高，所以 bodyY = drop - rest 时脚底正好贴地。
export function groundedCenterY(hip, knee) {
  const rest = legRig.upper + legRig.lower;
  return (
    legRig.upper * Math.cos(hip) + legRig.lower * Math.cos(hip + knee) - rest
  );
}

// 两条腿里更伸直的那条会把身体撑住，另一条自然离地——取 max 才对。
// 想让脚离地（腾空 / 抬腿），在结果上再加一个 air 高度。
export function plantedCenterY(hipR, kneeR, hipL, kneeL) {
  return Math.max(groundedCenterY(hipR, kneeR), groundedCenterY(hipL, kneeL));
}

export function pickByAliasPriority(items, names) {
  for (const name of names || []) {
    const match = (items || []).find((item) => item?.name === name);
    if (match) return match;
  }
  return null;
}

export function facingYawForDirection(direction, blend = 1, brisk = false) {
  // 朝向也随动作权重收回来，停步后不用等到最后一帧才突然转身。
  const yaw = (brisk ? .67 : .38) * clamp01(blend);
  return yaw && direction < 0 ? -yaw : yaw;
}

// 离散动作互斥，走路与任何离散动作互斥。
// requested 用仲裁键（spin / gesture / stomp / action / walk），
// jump、dance 这类身体动作统一归到 action。
const DISCRETE_ACTIONS = ["spin", "gesture", "stomp", "action"];

export function canStartAction(active, requested) {
  const state = active || {};
  const key = requested === "jump" || requested === "dance" ? "action" : requested;
  if (key !== "walk" && !DISCRETE_ACTIONS.includes(key)) return false;
  if (state.walk) return false;
  return !DISCRETE_ACTIONS.some((name) => Boolean(state[name]));
}

export function phaseEnvelope(progress, attackEnd = 0.28, releaseStart = 0.72) {
  const p = clamp01(progress);
  const attack = Math.max(0.001, Math.min(attackEnd, 0.999));
  const release = Math.max(attack, Math.min(releaseStart, 0.999));
  if (p <= 0 || p >= 1) return 0;
  if (p < attack) return smootherstep(p / attack);
  if (p <= release) return 1;
  return smootherstep((1 - p) / (1 - release));
}

function mixPose(a, b, t) {
  const u = clamp01(t);
  const out = {};
  for (const key of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    out[key] = (a[key] || 0) * (1 - u) + (b[key] || 0) * u;
  }
  return out;
}

// 非周期关键帧，每段首尾速度和加速度都回零。错开输入相位可让肩和头有先后。
function smoothKeys(keys, p) {
  for (let i = 1; i < keys.length; i++) {
    if (p <= keys[i][0]) {
      const [x0, v0] = keys[i - 1];
      const [x1, v1] = keys[i];
      const t = smootherstep((p - x0) / Math.max(1e-6, x1 - x0));
      return v0 + (v1 - v0) * t;
    }
  }
  return keys[keys.length - 1][1];
}

export function sampleIdleMotion(seconds) {
  const t = Number(seconds) || 0;
  const breath = Math.sin(t * 1.72) * 0.012;
  const weightShift = Math.sin(t * 0.61 + 0.45);
  const breatheR = .051 * Math.sin(t * 1.23 - .37) + .029 * weightShift;
  const breatheL = .046 * Math.sin(t * 1.15 + .93) - .031 * weightShift;
  return {
    breath,
    shoulderR: .012 * Math.sin(t * 1.72 - .54) + .007 * weightShift,
    shoulderL: .011 * Math.sin(t * 1.72 - .68) - .007 * weightShift,
    ...softFingers(breatheR, breatheL),
    centerY: Math.sin(t * 1.72 - 0.35) * 0.026,
    bodyX: weightShift * 0.018,
    bodyZ: weightShift * 0.028 + Math.sin(t * 1.13) * 0.009,
    headX: Math.sin(t * 0.49 + 0.35) * 0.018,
    headY: Math.sin(t * 0.43 + 0.8) * 0.055 + Math.sin(t * 0.91) * 0.012,
    headZ: -weightShift * 0.024 + Math.sin(t * 0.31 + 1.1) * 0.009,
    armR: Math.sin(t * 0.82 + 0.3) * 0.075 + Math.sin(t * 0.37) * 0.018,
    armL: -Math.sin(t * 0.82 + 0.3) * 0.062 + Math.sin(t * 0.53 + 1.2) * 0.023,
  };
}

// ---------------------------------------------------------------------------
// 张臂转圈（站着转）：反向扭身蓄势 → 张臂原地转满一圈 → 收臂站定。
// 腿全程不动：不抬腿、不屈膝、重心不上下——脚一旦离地/落地，看起来就像"踢一下"。
// ---------------------------------------------------------------------------

export function sampleSpinMotion(progress) {
  const p = clamp01(progress);
  const wind = smootherstep(p / .15);
  const turn = turnFraction((p - .15) / .68);
  const focus = phaseEnvelope(p, .11, .89);
  // 视线先留在观众身上，转到背面时抢先回头。腰肩略慢，收势时轻轻回弹。
  const spot = smoothKeys([[0,0],[.15,.14],[.35,-.32],[.43,-.36],[.6,.35],[.77,.11],[.91,-.04],[1,0]],p);
  const twist = smoothKeys([[0,0],[.135,-.12],[.33,.065],[.56,.02],[.77,.12],[.91,-.034],[1,0]],p);
  const trail = smoothKeys([[0,0],[.14,-.064],[.39,.18],[.6,.16],[.82,-.09],[.95,.012],[1,0]],p);
  const lean = smoothKeys([[0,0],[.15,-.045],[.41,.062],[.68,.041],[.854,-.038],[1,0]],p);
  const right = phaseEnvelope(p, .356, .69);
  const left = phaseEnvelope((p - .042) / .958, .395, .71);
  // 起转先带右手，逐渐打开左手。回正时屈肘吸收惯性，手指最后收拢。
  return {
    turns: turn - .031 * wind * (1 - turn),
    headY: spot, upperY: twist, armLag: trail,
    headX: smoothKeys([[0,0],[.13,.064],[.45,-.071],[.74,-.042],[.87,.094],[1,0]], p),
    smileEyes: .92 * smoothKeys([[.74,0],[.82,1],[.87,1],[.978,0]], p),
    bodyX: lean, bodyZ: smoothKeys([[0,0],[.14,.055],[.45,-.05],[.7,-.03],[.855,.063],[1,0]], p),
    armOpen: .455 * (right + left),
    armLead: .42 * (right - left) + .038 * Math.sin(2 * Math.PI * p) * focus,
    gather: .14 * phaseEnvelope(p, .12, .155) * (1 - right) + .19 * phaseEnvelope((p - .64) / .36, .55, .63),
    unfold: .56 * phaseEnvelope((p - .095) / .905, .36, .66),
    ground: focus, centerY: 0,
    legR: 0, legRZ: 0, kneeR: 0, footR: 0, legL: 0, kneeL: 0, footL: 0,
  };
}

// ---------------------------------------------------------------------------
// 害羞摸脸：抬手走弧线 → 迟疑一下 → 轻抚（手在动、头保持）→ 手先撤 → 头再回
// 手和头不同步是"活"的关键：手走完一半头才开始偏，手已经撤了头还停在原地。
// ---------------------------------------------------------------------------

export function sampleTouchFaceMotion(progress) {
  const p = clamp01(progress);
  const weight = phaseEnvelope(p, 0.26, 0.7);
  // 手的权重（领先）：起落都比头早
  const handLead = phaseEnvelope(p, 0.24, 0.72);
  // 头的权重（滞后）：起得晚、收得晚
  const headLag = phaseEnvelope(Math.max(0, (p - 0.06) / 0.94), 0.3, 0.62);

  if (weight === 0 && handLead === 0 && headLag === 0) {
    return { weight: 0, targetXOffset: 0, targetYOffset: 0, headX: 0, headY: 0, headZ: 0, bodyX: 0, bodyZ: 0 };
  }

  const approach = Math.sin(handLead * Math.PI);
  // 轻抚：主频 + 呼吸频叠加，避免机械的单频正弦
  const caressT = Math.max(0, Math.min(1, (p - 0.3) / 0.42));
  const caress = Math.sin(smootherstep(caressT) * Math.PI * 2);
  const contact = phaseEnvelope((p - .19) / .65, .26, .72);
  const breath = Math.sin(p * Math.PI * 5) * 0.012;
  // 抬手中段一次极轻的迟疑（害羞会先缩一下再贴上）
  const hesitate = Math.sin(Math.min(1, Math.max(0, (p - 0.2) / 0.1)) * Math.PI) * -0.05;

  return {
    weight: handLead,
    targetXOffset: (-.27 * approach + hesitate + .09 * caress) * handLead,
    targetYOffset: (.07 + .095 * caress + breath - .2 * approach) * handLead,
    targetZOffset: .13 * approach + .045 * contact,
    shoulderR: .058 * phaseEnvelope(p, .23, .68) - .016 * contact,
    indexR: -.145 * contact, middleR: -.106 * contact + .039 * caress,
    ringR: .035 * contact + .073 * caress, pinkyR: .162 * contact + .042 * caress,
    thumbR: .091 * contact,
    smileEyes: .87 * phaseEnvelope((p - .38) / .28, .33, .58),
    headX: 0.03 * headLag,
    headY: 0.05 * headLag,
    headZ: (-.079 + .018 * caress) * headLag,
    bodyX: 0.012 * headLag,
    bodyZ: -0.028 * headLag,
  };
}

// ---------------------------------------------------------------------------
// 跺脚：重心移到支撑腿 → 抬腿蓄势 → 重力加速下踩 → 触地冲击 + 余震 → 回正
// ---------------------------------------------------------------------------

const stompRestPose = () => ({
  centerX: 0,
  centerY: 0,
  bodyX: 0,
  bodyZ: 0,
  headX: 0,
  headZ: 0,
  upperY: 0,
  lowerY: 0,
  legR: 0,
  legL: 0,
  legRZ: 0,
  legLZ: 0,
  legRX: 0,
  legRY: 0,
  legLX: 0,
  legLY: 0,
  kneeR: 0,
  kneeL: 0,
  ankleR: 0,
  ankleL: 0,
  footR: 0,
  footL: 0,
  armR: 0,
  armL: 0,
  impact: 0,
});

export function sampleStompMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return stompRestPose();

  const rest = stompRestPose();
  // A 抬腿：重心先挪到支撑腿上，抬起的膝盖收在身前
  const raised = {
    centerX: 0.075,

    bodyX: 0.045,
    bodyZ: -0.055,
    headX: -0.02,
    headZ: 0.025,
    upperY: 0.045,
    lowerY: -0.05,
    // 右腿抬起，左膝微屈，左脚掌贴地。不要直接平移 D 骨。
    legR: 0.55,
    legL: 0.04,
    legRZ: -0.07,
    legLZ: 0.03,
    legRX: 0,
    legRY: 0,
    legLX: 0,
    legLY: 0,
    kneeR: -1.1,
    kneeL: -0.08,
    ankleR: 0.2,
    ankleL: 0,
    footR: 0.24,
    footL: 0.04,
    armR: 0.34,
    armL: -0.28,
    impact: 0,
  };
  // C 下踩到底：腿已经伸出去，脚掌朝下准备拍地
  const strike = {
    centerX: 0.02,

    bodyX: 0.02,
    bodyZ: -0.02,
    headX: 0.01,
    headZ: 0.01,
    upperY: 0.02,
    lowerY: -0.02,
    legR: 0.05,
    legL: 0.03,
    legRZ: -0.02,
    legLZ: 0.01,
    legRX: 0,
    legRY: 0,
    legLX: 0,
    legLY: 0,
    kneeR: -0.12,
    kneeL: -0.06,
    ankleR: 0.06,
    ankleL: 0,
    footR: 0.06,
    footL: 0.03,
    armR: 0.16,
    armL: -0.2,
    impact: 0,
  };
  // D 触地：身体被压下去，支撑腿弯曲，冲击沿着躯干传到头上
  const planted = {
    centerX: -0.045,

    bodyX: -0.05,
    bodyZ: 0.045,
    headX: 0.05,
    headZ: -0.03,
    upperY: -0.035,
    lowerY: 0.035,
    legR: 0.18,
    legL: 0.18,
    legRZ: 0.02,
    legLZ: -0.01,
    legRX: 0,
    legRY: 0,
    legLX: 0,
    legLY: 0,
    // 双腿对称屈膝吸收冲击——靠膝盖弯而不是把中心往地里压
    kneeR: -0.38,
    kneeL: -0.38,
    ankleR: 0.05,
    ankleL: 0,
    footR: 0.165,
    footL: 0.165,
    armR: -0.15,
    armL: 0.13,
    impact: 0,
  };
  // E 余震回弹：身体弹起来一点再落回站姿
  const recoil = {
    centerX: 0.015,

    bodyX: -0.02,
    bodyZ: 0.018,
    headX: 0.015,
    headZ: -0.012,
    upperY: -0.012,
    lowerY: 0.012,
    legR: 0.02,
    legL: 0.025,
    legRZ: 0.01,
    legLZ: 0,
    legRX: 0,
    legRY: 0,
    legLX: 0,
    legLY: 0,
    kneeR: -0.03,
    kneeL: -0.05,
    ankleR: 0.02,
    ankleL: 0,
    footR: 0.01,
    footL: 0.025,
    armR: -0.06,
    armL: 0.05,
    impact: 0,
  };

  let pose;
  if (p < 0.28) pose = mixPose(rest, raised, smootherstep(p / 0.28));
  else if (p < 0.34) pose = { ...raised };
  else if (p < 0.44) pose = mixPose(raised, strike, easeInCubic((p - 0.34) / 0.1));
  else if (p < 0.62) pose = mixPose(strike, planted, easeOutCubic((p - 0.44) / 0.18));
  else if (p < 0.78) pose = mixPose(planted, recoil, smootherstep((p - 0.62) / 0.16));
  else pose = mixPose(recoil, rest, smootherstep((p - 0.78) / 0.22));

  // 重心由支撑腿的几何决定，抬起的右腿自然离地
  pose.centerY = plantedCenterY(pose.legR, pose.kneeR, pose.legL, pose.kneeL);
  // 冲击：触地那一瞬最强，随后一次反向余震。只用于头和上半身的抖动，
  // 下蹲吸收已经由膝盖弯曲承担，不再额外把重心往地里压（否则脚会穿地）
  pose.impact = gauss(p, 0.44, 0.045) - 0.28 * gauss(p, 0.54, 0.05);
  pose.headX += 0.05 * pose.impact;
  pose.upperY -= 0.03 * pose.impact;
  return pose;
}

// ---------------------------------------------------------------------------
// 走动：标准步态周期
//   支撑期 = 脚跟着地 → 承重 → 蹬离（腿从最前走到最后）
//   摆动期 = 折叠前摆 → 伸直到脚跟着地（腿从最后走到最前）
// 关键是被忽略的三件事：支撑腿落地会弯一下再蹬直、摆动腿脚尖要上翘、
// 重心在双腿支撑时最低、单腿支撑时最高，并且始终偏向支撑腿那一侧。
// ---------------------------------------------------------------------------

export const WALK_STEP_RATE = 2.2; // 步/秒
export const BRISK_STEP_RATE = 3.1;

// 相位 0.25 附近右脚着地，0.5 为右脚单腿支撑，0.75 附近右脚蹬离。
// 步幅是模型空间里相邻两次落脚之间的距离，按真实腿长等比调整。
const WALK = {
  rate: WALK_STEP_RATE, stride: 2.64, push: 0.75,
  knee: makeCurve([
    [0, .72], [.12, .45], [.22, .29], [.25, .31], [.34, .43],
    [.50, .065], [.61, .08], [.69, .21], [.75, .335], [.90, .84],
  ]),
  pitch: makeCurve([
    [0, -.09], [.12, -.10], [.25, -.28], [.35, -.085], [.44, 0],
    [.50, .032], [.58, .06], [.65, .125], [.75, .29], [.80, .31], [.91, .095],
  ]),
};
const TROT = {
  rate: BRISK_STEP_RATE, stride: 3.45, push: 0.69,
  knee: makeCurve([
    [0, .96], [.14, .47], [.25, .20], [.31, .24], [.41, .55],
    [.50, .44], [.60, .29], [.69, .42], [.80, .88], [.91, 1.11],
  ]),
  pitch: makeCurve([
    [0, .045], [.14, -.13], [.25, -.105], [.31, -.07], [.40, 0],
    [.50, .04], [.60, .10], [.69, .29], [.80, .39], [.90, .26],
  ]),
};

function gaitLeg(gait, u, amount, scale) {
  // 支撑期让鞋底以桌宠的平移速度向后走，摆动期平滑追回双倍步幅。
  // 两段交界处的速度和加速度相同，脚跟落地时不向前蹭。
  const phase = u < 1 - gait.push ? u + 1 : u;
  const t = clamp01((phase - gait.push) / (2 - 2 * gait.push));
  // 慢走时脚跟在身后多停留一拍，先屈膝再向前摆。
  const swing = smootherstep(gait === WALK ? t ** 1.65 : t);
  const travel = 2 * gait.stride * scale * amount * (0.5 - phase + swing);
  const knee = -gait.knee(u) * amount;
  const foot = gait.pitch(u) * amount * (0.25 + 0.75 * amount);

  // 1883 实测，膝、踝骨相对父骨的前后偏移为 +0.019 / -0.236。
  // 鞋底在踝下 0.967。先扣除鞋底滚动，再由指定的前后位置反解屈髋角。
  const { upper, lower } = legRig;
  const kneeZ = .019 * scale, ankleZ = -.236 * scale, sole = .967 * scale;
  const a = upper + lower * Math.cos(knee) - ankleZ * Math.sin(knee);
  const b = kneeZ + lower * Math.sin(knee) + ankleZ * Math.cos(knee);
  const z = travel + kneeZ + ankleZ + sole * Math.sin(foot);
  const hip = Math.asin(Math.max(-1, Math.min(1, z / Math.hypot(a, b)))) - Math.atan2(b, a);
  // 取鞋跟和鞋尖较低的一端作支点，算出脚接触地面时的骨盆高度。
  const roll = Math.sin(foot);
  const ground = groundedCenterY(hip, knee) - kneeZ * Math.sin(hip) - ankleZ * Math.sin(hip + knee)
    - sole * (1 - Math.cos(foot)) + scale * Math.max(-.66 * roll, 1.1 * roll);
  return { hip, knee, foot, ground };
}

export function sampleWalkMotion(seconds, strength = 1, brisk = false, direction = -1) {
  const gait = brisk ? TROT : WALK;
  const amount = clamp01(strength);
  const u = (((Number(seconds) || 0) * gait.rate / 2) % 1 + 1) % 1;
  const phase = u * Math.PI * 2;
  const scale = (legRig.upper + legRig.lower) / 5.4;
  const r = gaitLeg(gait, u, amount, scale);
  const l = gaitLeg(gait, (u + 0.5) % 1, amount, scale);

  // 小跑蹬离时有一小段腾空。两脚换重时柔和地接上抛物线，减速后自然消失。
  let centerY = Math.max(r.ground, l.ground);
  if (brisk) {
    const dt = ((u + .04) % .5) - .25;
    const flight = scale * (.04 - 14 * dt * dt) * amount * amount;
    const width = .055 * scale * amount;
    const overlap = Math.max(0, width - Math.abs(flight - centerY));
    centerY = Math.max(centerY, flight) + (width ? overlap * overlap / (4 * width) : 0);
  }

  const step = Math.sin(phase);
  const swing = Math.sin(phase - .09);
  const arm = swing * (brisk ? .43 : .34);
  const elbow = brisk ? .63 : .22;
  const bend = swing * (brisk ? .20 : .13);
  const reach = .045 * swing * swing - (brisk ? .13 : 0);
  const pitch = (brisk ? .074 : .018) + .01 * Math.sin(2 * phase - .36);
  const turn = -Math.sin(phase - .24) * (brisk ? .11 : .075);
  // 普通步行仅侧身约 22°。视角更近的腿投影更长，前后脚分别做少许横向补偿。
  const lateral = brisk ? 0 : step * amount;
  const side = direction < 0 ? -1 : 1;
  const follow = Math.sin(phase - .43);
  const curl = brisk ? .29 : .068;
  const flex = brisk ? .15 : .106;
  return {
    ...softFingers((curl - flex * follow) * amount, (curl + flex * follow) * amount),
    shoulderR: (.016 - .026 * swing) * amount,
    shoulderL: (.016 + .026 * swing) * amount,
    centerX: -Math.cos(phase) * .018 * amount,
    centerY,
    bodyX: pitch * amount,
    bodyZ: step * .024 * amount,
    upperY: turn * amount,
    lowerY: step * .05 * amount,
    // 上身随步伐轻转，颈部做相反补偿，视线不随肩膀来回甩。
    headX: -pitch * .76 * amount,
    headY: -turn * .74 * amount,
    legR: r.hip, legL: l.hip,
    legRZ: lateral * (.006 - .028 * side), legLZ: lateral * (.006 + .028 * side),
    legRX: 0, legRY: 0, legLX: 0, legLY: 0,
    kneeR: r.knee, kneeL: l.knee,
    ankleR: r.foot + r.hip + r.knee,
    ankleL: l.foot + l.hip + l.knee,
    footR: r.foot, footL: l.foot,
    armR: (reach - arm) * amount,
    armL: (reach + arm) * amount,
    elbowR: (elbow - bend + .034 * follow) * amount,
    elbowL: (elbow + bend - .034 * follow) * amount,
  };
}

// ===========================================================================
// 第二批动作：手势类（IK 目标偏移）+ 身体类（沿用跺脚通道词汇）
// 所有曲线在 p=0 与 p=1 必须精确归零，动作之间才不会跳变。
// ===========================================================================

const gestureRestPose = () => ({
  weight: 0,
  shoulderR: 0,
  shoulderL: 0,
  targetXOffset: 0,
  targetYOffset: 0,
  targetZOffset: 0,
  targetXOffsetL: 0,
  targetYOffsetL: 0,
  targetZOffsetL: 0,
  headX: 0,
  headY: 0,
  headZ: 0,
  bodyX: 0,
  bodyZ: 0,
  upperY: 0,
});

// ---------------------------------------------------------------------------
// 招手：抬手走弧线 → 手举稳后左右摆 → 手先收回、头再回正
// 挥手时肩膀几乎不动、只有手在摆，读起来才像"打招呼"而不是"抡胳膊"。
// ---------------------------------------------------------------------------

export function sampleWaveMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();

  const lift = phaseEnvelope(p, 0.27, 0.69);
  const arc = Math.sin(lift * Math.PI);
  const tilt = phaseEnvelope((p - 0.075) / 0.925, 0.32, 0.76);
  // 到脸侧再挥两下，第二下稍轻。用摆动的平方画弧线，过中线时肩不会突然抖一下。
  const swingTime = clamp01((p - 0.21) / 0.54);
  const swing = Math.sin(swingTime * 4 * Math.PI)
    * phaseEnvelope(swingTime, 0.13, 0.86) * (1 - 0.26 * swingTime);
  const follow = Math.sin((p - 0.16) * 2 * Math.PI) * tilt;
  // 手指比手腕稍晚到位，小指到食指依次松开，收手时再轻轻蜷起。
  const flutter = lag => lift * (0.08 + 0.16 * Math.sin((swingTime - lag) * 4 * Math.PI) ** 2
    + 0.29 * (1 - phaseEnvelope(p - lag * 0.5, 0.25, 0.66)));

  return {
    weight: lift,
    shoulderR: .083 * phaseEnvelope(p, .23, .67) + .009 * swing ** 2,
    shoulderL: -.011 * tilt,
    wristR: .14 * swing,
    thumbR: .052 * lift + .04 * swing,
    smileEyes: .93 * phaseEnvelope((p - .317) / .234, .31, .56),
    indexR: flutter(.09) * .58, middleR: flutter(.06) * .85,
    ringR: flutter(.03), pinkyR: flutter(0) * 1.18,
    targetXOffset: -0.14 * arc + swing * 0.34,
    targetYOffset: -0.3 * arc + 0.08 * (lift - swing ** 2),
    targetZOffset: -0.1 * arc + 0.04 * lift,
    targetXOffsetL: 0,
    targetYOffsetL: 0,
    targetZOffsetL: 0,
    headX: 0.02 * tilt,
    headY: 0.05 * tilt + 0.02 * follow,
    headZ: -0.078 * tilt - 0.01 * follow,
    bodyX: -0.012 * lift,
    bodyZ: 0.026 * follow,
    upperY: 0.025 * follow,
  };
}

// 猫爪打气：右爪先压低再上送，左爪晚一点接拍，两爪轻弹一下再放下。
// 每拍先由肩带起，接着握爪、立腕，脑袋慢半拍跟进。
const CHEER_BEAT = [[.22, 0], [.295, -.17], [.40, 1], [.43, .98], [.545, -.1], [.625, 0]];

export function sampleCheerMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();
  const lift = phaseEnvelope(p, .245, .765);
  const arc = Math.sin(lift * Math.PI);
  const beat = t => smoothKeys(CHEER_BEAT, t);
  // 第二下更利落，给最后两只爪子一起打气留出时间。
  const leftTime = .4 + (p - .62) * 1.18;
  const right = beat(p), left = beat(leftTime);
  const leadR = beat(p + .024), leadL = beat(leftTime + .024);
  const follow = beat(p - .035) - beat(leftTime - .035);
  const bounce = smoothKeys([[.676, 0], [.718, -.075], [.783, .27], [.9, 0]], p);
  const nod = smoothKeys([[.67, 0], [.753, -.06], [.837, .126], [.97, 0]], p);
  // 基础手型是握拳。小指最先收，食指和拇指在稍后合拢，回落时逐渐松爪。
  const fingers = {};
  for (const [side, t] of [["R", p], ["L", leftTime]]) {
    const release = lag => lift * (1 - Math.max(0, beat(t + .049 - lag), bounce * 2.5));
    // 握稳时也给掌垫留一点余量，尤其是最长的中指。
    fingers["pinky" + side] = -.04 * lift - .81 * release(0);
    fingers["ring" + side] = -.11 * lift - .81 * release(.008);
    fingers["middle" + side] = -.23 * lift - .77 * release(.016);
    fingers["index" + side] = -.14 * lift - .99 * release(.024);
    fingers["thumb" + side] = -.06 * lift - .73 * release(.032);
  }
  return {
    ...fingers,
    weight: lift,
    shoulderR: .048 * lift + .045 * leadR,
    shoulderL: .048 * lift + .045 * leadL,
    targetXOffset: -.31 * arc - .28 * leadR + .11 * left + .32 * bounce,
    targetXOffsetL: .31 * arc + .32 * leadL - .11 * right - .32 * bounce,
    targetYOffset: -.26 * arc + .89 * right - .12 * left + bounce,
    targetYOffsetL: -.26 * arc + .83 * left - .12 * right + bounce,
    targetZOffset: -.08 * arc + .21 * beat(p - .018) + .36 * bounce,
    targetZOffsetL: -.08 * arc + .25 * beat(leftTime - .018) + .36 * bounce,
    wristR: .28 * beat(p - .012), wristL: .28 * beat(leftTime - .012),
    smileEyes: .95 * smoothKeys([[.275,0],[.385,1],[.443,1],[.535,0],[.689,0],[.76,1],[.839,1],[.958,0]], p),
    headX: .056 * lift - .12 * (right + left) + nod,
    headY: -.082 * follow,
    headZ: .155 * follow,
    bodyX: .038 * lift - .057 * (right + left) + .26 * nod,
    bodyZ: -.05 * (leadR - leadL),
    upperY: .078 * (leadR - leadL),
  };
}

// ---------------------------------------------------------------------------
// 剪刀手 / 比个耶：抬手 → 歪头 → 小幅度晃两下 → 收回
// 辨识度全在两件事上：手型（GESTURE_TARGETS.peace.handShape = peace）和歪头，
// 所以手臂不用大幅摆——手一摆，"耶"的手型就糊了。
// ---------------------------------------------------------------------------

export function samplePeaceMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();

  const raise = smootherstep(clamp01(p / 0.24));
  const lower = smootherstep(clamp01((1 - p) / 0.28));
  const lift = Math.min(raise, lower);
  // 抬手走弧线，别沿直线弹到目标点
  const arc = Math.sin(clamp01(lift) * Math.PI);
  const hold = phaseEnvelope(p, 0.3, 0.72);
  const wobble = Math.sin((p - 0.3) * Math.PI * 2 * 1.6) * hold;
  // 歪头比抬手晚 0.1 起步、比收手早回：先摆好"耶"，头再跟着歪过去，
  // 两个动作同时到位会读成"整颗头被手带过去"。
  const tiltIn = smootherstep(clamp01((p - 0.1) / 0.26));
  const tilt = Math.min(tiltIn, lower);

  return {
    weight: lift,
    shoulderR: .091 * phaseEnvelope(p, .206, .69) + .012 * wobble,
    shoulderL: -.011 * tilt,
    wristR: .078 * wobble - .08 * arc,
    wink: .97 * phaseEnvelope((p - .377) / .234, .27, .61),
    thumbR: -.34 * arc,
    pinkyR: -.21 * arc, ringR: -.42 * arc,
    targetXOffset: -0.1 * arc + wobble * 0.06,
    indexR: 1.13 * lift * (1 - phaseEnvelope(p, .29, .71)),
    middleR: 1.25 * lift * (1 - phaseEnvelope(p, .35, .67)),
    targetYOffset: -.26 * arc + .048 * wobble ** 2,
    targetZOffset: -.1 * arc + .05 * lift + .16 * phaseEnvelope((p - .25) / .495, .345, .62),
    targetXOffsetL: 0,
    targetYOffsetL: 0,
    targetZOffsetL: 0,
    headY: 0.03 * lift,
    // 歪头：头骨绕 +Z 正转会把头顶送向 -X（她的右侧 = 画面左边），
    // 所以要往**画面右边**歪得用负角度。
    headZ: -0.21 * tilt + 0.02 * wobble * tilt,
    // 顺带让头顶往歪的方向偏一点点，否则像整颗头绕着脖子硬转
    headX: 0.02 * lift + 0.03 * tilt,
    bodyX: -0.01 * lift,
    bodyZ: 0.025 * lift,
    upperY: 0.03 * lift,
  };
}

// ---------------------------------------------------------------------------
// 比心（**双手**）：两只手抬到下巴前向中线合拢，轻轻往前送一下
//
// 这条曲线原本就在，当年因为"IK 控制不了腕部朝向，两只手做不出指尖相碰的心形"
// 被下线（见 docs/UNIMATE.md）。现在腕部朝向（WRIST.md）和手指 IK（FINGER-IK.md）
// 都有了，手型交给 GESTURE_TARGETS.heart 的 palm + handShape + meet 去约束：
// 曲线只管"把两只手送到位、合拢、递出去"，指尖怎么碰由 IK 负责。
// ---------------------------------------------------------------------------

export function sampleHeartMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();

  const raise = smootherstep(clamp01(p / 0.28));
  const lower = smootherstep(clamp01((1 - p) / 0.3));
  const lift = Math.min(raise, lower);
  // 先合拢，再整体往前送一下（心形的"递出去"）
  const gather = smootherstep(clamp01((p - 0.18) / 0.3));
  const pulse = Math.sin(clamp01((p - 0.34) / 0.36) * Math.PI);

  return {
    weight: lift,
    shoulderR: 0.06 * lift,
    shoulderL: 0.06 * lift,
    targetXOffset: 0.1 * lift * gather + 0.03 * pulse,
    targetYOffset: 0.05 * lift + 0.03 * pulse,
    targetZOffset: 0.06 * lift + 0.06 * pulse,
    targetXOffsetL: -0.1 * lift * gather - 0.03 * pulse,
    targetYOffsetL: 0.05 * lift + 0.03 * pulse,
    targetZOffsetL: 0.06 * lift + 0.06 * pulse,
    headX: 0.015 * lift,
    headY: 0.04 * lift,
    headZ: -0.09 * lift,
    bodyX: 0.008 * lift,
    bodyZ: 0.025 * Math.sin(p * Math.PI * 2) * lift,
    upperY: 0,
  };
}

// ---------------------------------------------------------------------------
// 伸懒腰：双手举过头顶 → 后仰含胸、肩胛打开 → 停留 → 收回
// 拉伸的主导是"上身后仰 + 手往上够"，不是把手举高而已。
// ---------------------------------------------------------------------------

// 已下线（2026-11：主人觉得不自然，未在 actions.mjs 注册，菜单里不出现）。
// 想恢复：把 GESTURES / GESTURE_TARGETS / ACTIONS 里对应的条目加回去即可。
export function sampleStretchMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();

  const raise = smootherstep(clamp01(p / 0.3));
  const lower = smootherstep(clamp01((1 - p) / 0.32));
  const lift = Math.min(raise, lower);
  // 拉伸脉冲：手张开到位后再往前上方"够"一下，然后慢慢收回
  const reach =
    smootherstep(clamp01((p - 0.28) / 0.24)) * smootherstep(clamp01((0.86 - p) / 0.26));
  const breath = Math.sin((p - 0.2) * Math.PI * 2 * 1.1);

  return {
    weight: lift,
    shoulderR: 0.15 * lift,
    shoulderL: 0.15 * lift,
    targetXOffset: -0.14 * reach + 0.04 * breath * reach,
    targetYOffset: 0.34 * reach + 0.04 * breath * reach,
    targetZOffset: 0.12 * reach,
    targetXOffsetL: 0.14 * reach - 0.04 * breath * reach,
    targetYOffsetL: 0.34 * reach + 0.04 * breath * reach,
    targetZOffsetL: 0.12 * reach,
    headX: -0.16 * lift,
    headY: 0.015 * breath * reach,
    headZ: 0.02 * breath * reach,
    bodyX: -0.14 * lift,
    bodyZ: 0.015 * breath * reach,
    upperY: 0.05 * breath * reach,
  };
}

// ---------------------------------------------------------------------------
// 拍手鼓掌：双手收到胸前中线，按节拍开合三次
// ---------------------------------------------------------------------------

// 已下线（2026-11：主人觉得不自然，未在 actions.mjs 注册，菜单里不出现）。
// 想恢复：把 GESTURES / GESTURE_TARGETS / ACTIONS 里的条目加回去即可。
export function sampleClapMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();

  const raise = smootherstep(clamp01(p / 0.2));
  const lower = smootherstep(clamp01((1 - p) / 0.22));
  const lift = Math.min(raise, lower);
  // 三次清楚的拍手：0 分开、1 合掌
  const beat = Math.sin(clamp01((p - 0.2) / 0.58) * Math.PI * 2 * 3);
  const close = Math.max(0, beat);
  // 合掌收到 ±0.35（两只手腕相隔 0.7），指尖不会插到一起
  const meet = 0.5 * lift * (0.1 + 0.9 * close);

  return {
    weight: lift,
    shoulderR: 0.05 * lift,
    shoulderL: 0.05 * lift,
    targetXOffset: meet,
    targetYOffset: 0.06 * lift + 0.04 * close * lift,
    targetZOffset: 0.04 * lift,
    targetXOffsetL: -meet,
    targetYOffsetL: 0.06 * lift + 0.04 * close * lift,
    targetZOffsetL: 0.04 * lift,
    headX: 0.035 * close * lift,
    headY: 0.012 * close * lift,
    headZ: -0.02 * lift,
    bodyX: 0.015 * lift,
    bodyZ: 0,
    upperY: 0,
  };
}
// ---------------------------------------------------------------------------
// 理头发（手势，只由待机调度触发）：手抬到头侧 → 顺着头发往后捋两下 → 放下
// 手掌朝后（-Z）贴着头发走，所以手位间隙允许很小（和摸脸一样属于"该贴上去"的动作）。
// ---------------------------------------------------------------------------

export function sampleHairTuckMotion(progress) {
  const p = clamp01(progress);
  if (p <= 0 || p >= 1) return gestureRestPose();

  const raise = smootherstep(clamp01(p / 0.3));
  const lower = smootherstep(clamp01((1 - p) / 0.34));
  const lift = Math.min(raise, lower);
  // 抬手走弧线，别沿直线弹过去
  const arc = Math.sin(clamp01(lift) * Math.PI);
  const hold = phaseEnvelope(p, 0.36, 0.68);
  // 两下"往后捋"：沿头发方向小幅来回
  const brush = Math.sin((p - 0.34) * Math.PI * 2 * 2) * hold;
  // 头微微偏向手那边，手才不是凭空贴在旁边
  const tilt = smootherstep(clamp01((p - 0.16) / 0.26)) * lower;

  return {
    weight: lift,
    shoulderR: .105 * lift + .014 * brush,
    shoulderL: 0,
    indexR: -.16 * hold, middleR: -.19 * hold + .055 * brush,
    ringR: -.08 * hold + .08 * brush, pinkyR: .06 * hold + .094 * brush,
    targetXOffset: -0.06 * arc + 0.1 * brush,
    targetYOffset: -.22 * arc - .107 * brush,
    targetZOffset: -0.08 * arc,
    targetXOffsetL: 0,
    targetYOffsetL: 0,
    targetZOffsetL: 0,
    headX: 0.02 * lift,
    headY: 0.05 * lift,
    headZ: 0.08 * tilt + 0.01 * brush,
    bodyX: -0.01 * lift,
    bodyZ: 0.02 * tilt,
    upperY: 0.03 * tilt,
  };
}

// ---------------------------------------------------------------------------
// 打瞌睡 / 睡觉的姿态，按权重叠在待机之上（见 renderer/sleep.mjs）。
// 和离散动作不同：它没有"开始/结束"，是一个持续状态，所以三条通道都是随时间的
// 连续函数，不需要在某个 p 上归零。
// ---------------------------------------------------------------------------

// 待机呼吸 + 睡意，按 blend 插值：0 = 纯待机，1 = 纯睡着。
// 两条曲线都是时间的连续函数（没有起止点），所以线性插值也不会产生跳变——
// 这就是"困"和"醒"能平滑过渡的全部理由。
export function sampleRestMotion(seconds, blend = 0) {
  const w = clamp01(blend);
  const idle = sampleIdleMotion(seconds);
  if (w <= 0) return idle;
  return mixPose(idle, sampleSleepMotion(seconds), w);
}

export function sampleSleepMotion(seconds) {
  const t = Number(seconds) || 0;
  // 呼吸放慢到 1/3（0.58 vs 待机的 1.72），幅度反而更大——睡着时呼吸更深
  const breath = Math.sin(t * 0.58) * 0.027;
  // 缓慢起伏的"点头打盹"：0..1，周期约 20 秒
  const nod = 0.5 + 0.5 * Math.sin(t * 0.31 - 0.6);
  return {
    breath,
    centerY: Math.sin(t * 0.58 - 0.4) * 0.05,
    bodyX: 0.05 + nod * 0.03,
    bodyZ: Math.sin(t * 0.23) * 0.014,
    headX: 0.12 + nod * 0.12,
    headY: Math.sin(t * 0.19) * 0.03,
    headZ: Math.sin(t * 0.27) * 0.022,
    upperY: 0,
    armR: Math.sin(t * 0.4) * 0.02,
    armL: -Math.sin(t * 0.4) * 0.02,
  };
}

// ---------------------------------------------------------------------------
// 待机微动作（不进菜单）：空闲时随机叠在待机呼吸上播一小段。
//
// 三条都**不碰手臂 IK、不抬脚**——待机姿态下最怕的就是"手突然飞起来"或
// "脚离地"，所以只用髋 / 膝 / 肩 / 头这些幅度小、好收敛、出错也不刺眼的通道。
// 每条在 p=0 / p=1 都归零，和离散动作一样的约定。
// ---------------------------------------------------------------------------

// 重心换脚：髋部左右挪，支撑那侧的膝盖挺一点、另一侧松一点，头跟着慢半拍
export function sampleIdleShiftMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  const env = phaseEnvelope(p, 0.22, 0.78);
  const swing = Math.sin(p * Math.PI * 2); // 左 → 右 → 回中，首尾都在原点
  const s = swing * env;
  return {
    ...rest,
    centerX: 0.17 * s,
    // 髋挪过去，上身反向倾一点才像"用腿撑着"，不是整个人平移
    bodyZ: 0.05 * s,
    upperY: -0.03 * s,
    kneeR: -0.055 * Math.max(0, s),
    kneeL: -0.055 * Math.max(0, -s),
    headX: 0.012 * env,
    headY: 0.045 * Math.sin(p * Math.PI * 2 - 0.6) * env,
    headZ: -0.035 * s,
  };
}

// 耸肩：两肩一起抬一下再落，头被"压"低一点（比歪头更小、更闷）
export function sampleIdleShrugMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  const up = smootherstep(clamp01(p / 0.3)) * smootherstep(clamp01((1 - p) / 0.36));
  return {
    ...rest,
    shoulderR: 0.13 * up,
    shoulderL: 0.13 * up,
    headX: 0.035 * up,
    upperY: -0.02 * up,
    centerY: -0.012 * up,
  };
}

// 侧耳听：先转头，再把一边肩膀凑近，停一下后再小幅确认。
export function sampleIdleListen(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;
  const turn = phaseEnvelope(p, 0.24, 0.65);
  const ear = smoothKeys([[0, 0], [.12, 0], [.37, 1], [.51, .76], [.64, 1.05], [.95, 0]], p);
  return {
    ...rest,
    headY: -.19 * turn, headZ: .126 * ear, headX: -.033 * turn,
    bodyZ: .046 * ear, upperY: -.043 * ear, shoulderL: .062 * ear,
    armZL: .05 * ear, armZR: -.033 * ear,
  };
}

// 看鞋尖：先低头，然后伸脚轻点一下。右脚的前移由髋和膝的夹角产生。
export function sampleIdleToeTap(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;
  const down = phaseEnvelope(p, .26, .73);
  const leg = smoothKeys([[0, 0], [.15, 0], [.4, 1], [.69, 1], [.92, 0]], p);
  const tap = smoothKeys([[0, 0], [.23, 0], [.39, 1], [.51, 0], [.62, .76], [.76, 0]], p);
  const hip = .092 * leg;
  const knee = -.064 * leg - .052 * tap;
  return {
    ...rest,
    headX: .17 * down, headY: -.114 * leg, bodyX: .048 * leg,
    upperY: -.056 * leg, bodyZ: -.032 * leg,
    legR: hip, kneeR: knee, footR: .14 * tap - hip - knee,
    armZR: -.08 * leg, armZL: .063 * leg,
  };
}

// 哼小调：肩膀跟两拍，头稍稍落后。两侧手始终留在裙边外。
export function sampleIdleHum(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;
  const w = phaseEnvelope(p, .2, .74);
  const beat = Math.PI * 4 * p;
  const sway = Math.sin(beat) * w;
  return {
    ...rest,
    headZ: .089 * Math.sin(beat - .56) * w, headX: -.036 * Math.cos(beat * 2) * w,
    bodyZ: .052 * sway, upperY: .046 * Math.sin(beat - .34) * w,
    shoulderR: .047 * (w + sway), shoulderL: .047 * (w - sway),
    armR: -.065 * sway, armL: .065 * sway,
    armZR: -.09 * w, armZL: .09 * w,
  };
}

// 轻轻后仰：像叹了口气 / 伸了半个懒腰。手不动（举过头顶够不到，是那个老问题）
export function sampleIdleLeanMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  const bend = smootherstep(clamp01(p / 0.36)) * smootherstep(clamp01((1 - p) / 0.42));
  const breath = Math.sin(p * Math.PI * 2);
  return {
    ...rest,
    bodyX: -0.11 * bend, // 负 = 后仰（鞠躬前折是正的）
    headX: -0.1 * bend,
    shoulderR: 0.1 * bend,
    shoulderL: 0.1 * bend,
    upperY: 0.02 * breath * bend,
    centerY: -0.015 * bend,
  };
}

// ---------------------------------------------------------------------------
// 鞠躬（身体类）：上身折下去、头跟着低、膝盖轻点一下再起身。
// 手不做 IK——手臂本来就挂在躯干下面，弯腰时会自然跟下去，不会插进裙子。
// ---------------------------------------------------------------------------

export function sampleBowMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  // 0.26 折下去，中间停住，最后 0.34 起身（起身比弯腰慢一点，像在致意）
  const down = smootherstep(clamp01(p / 0.26));
  const up = smootherstep(clamp01((1 - p) / 0.34));
  const bend = Math.min(down, up);
  // 停住的时候不是死帧，留一点呼吸
  const settle = Math.sin(clamp01((p - 0.26) / 0.4) * Math.PI) * 0.012;
  const follow = phaseEnvelope((p - .042) / .958, .264, .685);

  const pose = {
    ...rest,
    bodyX: 0.34 * bend + settle,
    headX: .105 * bend + .052 * follow,
    smileEyes: .84 * phaseEnvelope((p - .095) / .753, .24, .72),
    shoulderR: -.038 * follow, shoulderL: -.032 * follow,
    handW: follow, ...softFingers(-.158 * bend, -.144 * bend),
    upperY: -0.02 * bend,
    legR: 0.05 * bend,
    legL: 0.05 * bend,
    kneeR: -0.16 * bend,
    kneeL: -0.16 * bend,
    footR: 0.09 * bend,
    footL: 0.09 * bend,
    armR: -.092 * bend - .067 * follow,
    armL: -.09 * bend - .061 * follow,
    elbowR: .128 * follow,
    elbowL: .119 * follow,
  };
  pose.centerY = plantedCenterY(pose.legR, pose.kneeR, pose.legL, pose.kneeL);
  return pose;
}

// 自然垂手时小指比食指更弯，拇指轻靠掌侧。各通道为相对放松手型的弧度。
function softFingers(r, l) {
  return {
    thumbR: .25 * r, indexR: .56 * r, middleR: .78 * r, ringR: .94 * r, pinkyR: 1.09 * r,
    thumbL: .25 * l, indexL: .56 * l, middleL: .78 * l, ringL: .94 * l, pinkyL: 1.09 * l,
  };
}

// 点头答应：两下点头，身体跟着轻轻一沉（屈膝而不是把重心往地里压）
const NOD_KEYS = [
  [0, 0], [0.1, -0.1], [0.3, 1], [0.495, -0.085],
  [0.65, 0.73], [0.875, -0.055], [0.96, 0],
];

export function sampleNodMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  // 先稍抬下巴，第二下较轻；上身约晚 55ms 吸收点头的力。
  const beat = smoothKeys(NOD_KEYS, p);
  const follow = smoothKeys(NOD_KEYS, p - 0.04);
  const bend = follow * follow;
  const trail = smoothKeys(NOD_KEYS, p - .064);
  const pose = {
    ...rest, handW: phaseEnvelope(p, .22, .8), ...softFingers(.155 * trail, .128 * trail),
    eyeClose: .91 * phaseEnvelope((p - .181) / .235, .37, .55),
    shoulderR: -.032 * follow, shoulderL: -.028 * follow,
    armR: -.055 * trail, armL: -.047 * trail,
    elbowR: .058 * trail, elbowL: .049 * trail,
  };
  pose.headX = 0.3 * beat;
  pose.headZ = -0.018 * phaseEnvelope(p, 0.27, 0.72);
  pose.bodyX = 0.045 * follow;
  pose.upperY = 0.018 * follow;
  pose.legR = pose.legL = 0.04 * bend;
  pose.kneeR = pose.kneeL = -0.075 * bend;
  pose.footR = pose.footL = 0.035 * bend;
  pose.centerY = plantedCenterY(pose.legR, pose.kneeR, pose.legL, pose.kneeL);
  return pose;
}

// ---------------------------------------------------------------------------
// 摇头拒绝：左右摆头，肩带反向带一点
// ---------------------------------------------------------------------------

export function sampleShakeMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  // 从第一摆逐渐衰减，肩带稍晚跟上；起止都在正弦过零处，不截断最后半拍。
  const env = phaseEnvelope(p, 0.16, 0.8);
  const sweep = (t) => Math.sin(t * Math.PI * 5)
    * phaseEnvelope(t, 0.14, 0.72) * (1 - 0.52 * smootherstep((t - 0.28) / 0.5));
  const beat = sweep(p);
  const follow = sweep((p - 0.045) / 0.955);
  const pose = { ...rest };
  pose.headY = 0.34 * beat;
  pose.headZ = -0.05 * beat;
  pose.upperY = -0.07 * follow;
  pose.bodyZ = -0.036 * follow;
  pose.armZR = -.045 * env + .033 * follow;
  pose.armZL = .045 * env + .033 * follow;
  pose.armR = .059 * follow; pose.armL = -.059 * follow;
  pose.shoulderR = .032 * follow; pose.shoulderL = -.032 * follow;
  pose.handW = env;
  Object.assign(pose, softFingers(.18 + .092 * follow, .18 - .092 * follow));
  return pose;
}

// ---------------------------------------------------------------------------
// 歪头卖萌：头慢慢歪到位，肩一耸、重心偏一点，停一会儿再回正
// ---------------------------------------------------------------------------

export function sampleTiltMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  const env = phaseEnvelope(p, 0.22, 0.78);
  const drift = Math.sin(p * Math.PI * 2 * 0.8);
  const pose = { ...rest };
  const follow = phaseEnvelope((p - .051) / .949, .233, .704);
  pose.headZ = (.233 + .017 * drift) * env;
  pose.headY = 0.07 * env + 0.02 * drift * env;
  pose.headX = 0.02 * env;
  pose.shoulderR = .067 * follow + .015 * drift * follow;
  pose.shoulderL = -.019 * follow;
  pose.elbowR = .139 * follow;
  pose.armL = .057 * follow;
  pose.wink = .95 * phaseEnvelope((p - .364) / .241, .33, .61);
  pose.handW = follow;
  Object.assign(pose, softFingers(.246 + .069 * drift, .073));
  pose.bodyZ = 0.05 * env;
  pose.centerX = 0.03 * env;
  pose.upperY = 0.03 * env;
  return pose;
}

// ---------------------------------------------------------------------------
// 身体类动作通道表：与 stompRestPose() 同名词汇，多出 air / armZR / armZL /
// armOpen（air 只参与 centerY 计算，不直接驱动骨骼）。
// ---------------------------------------------------------------------------

export const bodyRestPose = () => ({
  centerX: 0,
  centerY: 0,
  air: 0,
  bodyX: 0,
  bodyZ: 0,
  headX: 0,
  headY: 0,
  headZ: 0,
  upperY: 0,
  lowerY: 0,
  legR: 0,
  legL: 0,
  legRZ: 0,
  legLZ: 0,
  legRX: 0,
  legRY: 0,
  legLX: 0,
  legLY: 0,
  kneeR: 0,
  kneeL: 0,
  ankleR: 0,
  ankleL: 0,
  footR: 0,
  footL: 0,
  armR: 0,
  armL: 0,
  armZR: 0,
  armZL: 0,
  elbowR: 0,
  elbowL: 0,
  armOpen: 0,
  shoulderR: 0,
  shoulderL: 0,
  // 双手 IK 接管权重（0 = 纯手臂欧拉角，1 = 完全按手部目标点解算）
  handW: 0,
  handDX: 0,
  handDXL: 0,
  handDY: 0,
  handDZ: 0,
  impact: 0,
});

// ---------------------------------------------------------------------------
// 原地跳：下蹲蓄力 → 蹬地起跳 → 空中收腿 → 落地屈膝卸力 → 起身回正
// 起跳前手臂先往后摆、腾空时张开，落地时手臂往前压，重心才像被抛起来。
// ---------------------------------------------------------------------------

// 已下线：主人觉得大臂僵硬。恢复方式同上（记得同时恢复 BODY_HANDS.jump）。
export function sampleJumpMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  const crouch = {
    ...rest,
    bodyX: 0.2,
    headX: -0.05,
    legR: 0.32,
    legL: 0.32,
    kneeR: -0.92,
    kneeL: -0.92,
    footR: 0.3,
    footL: 0.3,
    armR: -0.34,
    armL: -0.34,
    armZR: 0.12,
    armZL: -0.12,
    elbowR: 0.3,
    elbowL: 0.3,
  };
  const launch = {
    ...rest,
    bodyX: -0.08,
    headX: -0.03,
    legR: 0.04,
    legL: 0.04,
    kneeR: -0.06,
    kneeL: -0.06,
    footR: 0.3,
    footL: 0.3,
    elbowR: 0.5,
    elbowL: 0.5,
    handW: 0.4,
    handDY: 0.05,
    shoulderR: 0.08,
    shoulderL: 0.08,
    air: 0.08,
  };
  const apex = {
    ...rest,
    bodyX: -0.05,
    headX: 0.03,
    legR: 0.45,
    legL: 0.45,
    kneeR: -1.05,
    kneeL: -1.05,
    footR: 0.32,
    footL: 0.32,
    handW: 1,
    handDY: 0.45,
    handDZ: -0.08,
    shoulderR: 0.18,
    shoulderL: 0.18,
    air: 1.25,
  };
  const fall = {
    ...rest,
    bodyX: 0.02,
    headX: 0.05,
    legR: 0.16,
    legL: 0.16,
    kneeR: -0.26,
    kneeL: -0.26,
    footR: -0.04,
    footL: -0.04,
    elbowR: 0.35,
    elbowL: 0.35,
    handW: 0.5,
    handDY: 0.2,
    air: 0.1,
  };
  const land = {
    ...rest,
    bodyX: 0.18,
    headX: 0.1,
    legR: 0.3,
    legL: 0.3,
    kneeR: -0.78,
    kneeL: -0.78,
    footR: 0.2,
    footL: 0.2,
    armR: -0.22,
    armL: -0.22,
    elbowR: 0.5,
    elbowL: 0.5,
    armOpen: 0.12,
  };

  let pose;
  if (p < 0.16) pose = mixPose(rest, crouch, smootherstep(p / 0.16));
  else if (p < 0.2) pose = { ...crouch };
  else if (p < 0.28) pose = mixPose(crouch, launch, easeInCubic((p - 0.2) / 0.08));
  else if (p < 0.4) pose = mixPose(launch, apex, easeOutCubic((p - 0.28) / 0.12));
  else if (p < 0.6) pose = mixPose(apex, fall, easeInCubic((p - 0.4) / 0.2));
  else if (p < 0.72) pose = mixPose(fall, land, easeOutCubic((p - 0.6) / 0.12));
  else pose = mixPose(land, rest, smootherstep((p - 0.72) / 0.28));

  // 重心 = 腿部几何决定的高度 + 腾空高度；落地屈膝时自然沉下去
  pose.centerY = plantedCenterY(pose.legR, pose.kneeR, pose.legL, pose.kneeL) + pose.air;
  pose.impact = gauss(p, 0.665, 0.03);
  pose.headX += 0.07 * pose.impact;
  pose.upperY -= 0.045 * pose.impact;
  return pose;
}

// ---------------------------------------------------------------------------
// 摇摆舞步：重心左右倒替，双手叉腰，抬起的膝盖跟着节拍屈伸
// 用相位包络把周期动作收在 0/1 两端，所以它和离散动作之间不会跳变。
// ---------------------------------------------------------------------------

export function sampleDanceMotion(progress) {
  const p = clamp01(progress);
  const pose = bodyRestPose();
  if (p <= 0 || p >= 1) return pose;

  const w = phaseEnvelope(p, .12, .86);
  const beat = (p - .027) * Math.PI * 7.2;
  const pulse = Math.sin(beat);
  const sway = pulse * (1.27 - .27 * pulse * pulse);
  // 正半拍右脚支撑（模型 -X）。先移胯，跨过中线后才提起另一只脚。
  const accent = .87 + .13 * Math.cos(beat * .5 - .71);
  const shift = -.46 * sway * w * accent;
  const shoulders = Math.sin(beat - .32);
  const head = Math.sin(beat - .73);
  const lowerY = -.058 * sway * w;
  const liftL = Math.max(0, (pulse - .23) / .77) ** 2 * w * accent;
  const liftR = Math.max(0, (-pulse - .23) / .77) ** 2 * w * accent;
  const bend = (.115 + .122 * (1 - pulse * pulse)) * w;
  const { upper, lower } = legRig;
  const hipFor = angle => Math.atan2(lower * Math.sin(angle), upper + lower * Math.cos(angle));
  const lean = -Math.asin(shift / (upper + lower * Math.cos(bend)));
  // 腿的局部 X 方向和腰部转向一起变化。脚踝反向补偿，支撑脚不随胯摆走。
  const swivel = .925 * lowerY / (upper + lower);
  const kneeR = -bend - .54 * liftR, kneeL = -bend - .54 * liftL;
  const legR = hipFor(-kneeR) - swivel + .084 * liftR;
  const legL = hipFor(-kneeL) + swivel + .084 * liftL;
  const plantedHip = hipFor(bend) - Math.sign(pulse) * swivel;
  const side = Math.sin(beat + .38);
  const arc = 2 * w * (1 - w);

  return {
    ...pose,
    ground: w, centerX: shift, centerY: plantedCenterY(legR, kneeR, legL, kneeL),
    // 1883 的膝和脚踝前后错开，除了腿长投影还要扣除这一段的升高。
    floorAdjust: -.019 * Math.sin(plantedHip) + .236 * Math.sin(plantedHip - bend)
      - (upper + lower) * (1 - Math.cos(lean)),
    legR, legL, kneeR, kneeL, legRZ: lean, legLZ: lean,
    footR: -legR - kneeR - .095 * liftR, footL: -legL - kneeL - .095 * liftL,
    footRZ: -lean, footLZ: -lean,
    lowerY, upperY: .142 * shoulders * w,
    bodyX: .037 * Math.cos(beat * 2 - .2) * w,
    bodyZ: .086 * shoulders * w,
    headX: .045 * Math.cos(beat * 2 - .67) * w,
    headY: -.135 * head * w, headZ: -.066 * head * w,
    shoulderR: .058 * Math.max(0, side) ** 2 * w,
    shoulderL: .058 * Math.max(0, -side) ** 2 * w,
    handW: w, handDX: -arc, handDXL: arc,
    handDY: .085 * shoulders * w, handDYL: -.085 * shoulders * w,
    handDZ: -.075 * side * w, handDZL: .075 * side * w,
  };
}

// ---------------------------------------------------------------------------
// 左右张望：先看左边停一下、再看右边停一下，最后回正。
// 只有头和肩在转——脚不动、重心不挪，桌面上不会出现"滑步"。
// ---------------------------------------------------------------------------

export function sampleLookAroundMotion(progress) {
  const p = clamp01(progress);
  const rest = bodyRestPose();
  if (p <= 0 || p >= 1) return rest;

  const yaw = smoothKeys(
    [[0, 0], [0.16, 0.46], [0.34, 0.46], [0.5, -0.02], [0.66, -0.5], [0.84, -0.5], [1, 0]],
    p
  );
  // 停住的时候不是死帧：留一点点微摆
  const drift = Math.sin(p * Math.PI * 6) * 0.006 * phaseEnvelope(p, 0.3, 0.7);

  const pose = { ...rest };
  pose.headY = yaw + drift;
  // 肩膀跟着转一点，否则看起来像头在脖子上打转
  const follow = smoothKeys([[0,0],[.22,.46],[.36,.46],[.55,-.02],[.71,-.5],[.866,-.5],[1,0]], p);
  pose.upperY = follow * .31;
  pose.shoulderR = .071 * follow; pose.shoulderL = -.071 * follow;
  pose.armR = .116 * follow; pose.armL = -.116 * follow;
  pose.handW = phaseEnvelope(p, .2, .81);
  Object.assign(pose, softFingers(.067 + .206 * follow, .067 - .206 * follow));
  pose.eyeClose = phaseEnvelope((p - .438) / .112, .38, .5);
  pose.headZ = -Math.abs(yaw) * 0.05;
  pose.headX = Math.abs(yaw) * 0.04 + drift * 0.5;
  pose.bodyZ = yaw * 0.04;
  return pose;
}

