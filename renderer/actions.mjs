// 动作清单：菜单、托盘、动作预览 studio 与 pet.js 共用这一份。
// 这里不引入 three，纯数据 + 曲线，node --test 可以直接 import。
import {
  bodyRestPose,
  sampleBowMotion,
  sampleCheerMotion,
  sampleDanceMotion,
  sampleLookAroundMotion,
  sampleHairTuckMotion,
  sampleHeartMotion,
  sampleIdleHum,
  sampleIdleLeanMotion,
  sampleIdleListen,
  sampleIdleShiftMotion,
  sampleIdleShrugMotion,
  sampleIdleToeTap,
  sampleNodMotion,
  samplePeaceMotion,
  sampleShakeMotion,
  sampleTiltMotion,
  sampleTouchFaceMotion,
  sampleWaveMotion,
} from "./motion.mjs";
import { GESTURE_PACK as CLASSIC_GESTURES } from "./gesture-pack.mjs";
import { CUTE_GESTURES } from "./cute-gestures.mjs";
import blowKiss from "./blow-kiss.mjs";
import askHug from "./ask-hug.mjs";
import rubEyes from "./rub-eyes.mjs";
import { HEART_GESTURES } from "./heart-gestures.mjs";
import { REQUEST_POSES } from "./request-poses.mjs";
import { BODY_PACK } from "./body-pack.mjs";
const INTERACTIONS = [blowKiss, askHug, rubEyes];
const GESTURE_PACK = [...HEART_GESTURES, ...CUTE_GESTURES, ...CLASSIC_GESTURES, ...REQUEST_POSES, ...INTERACTIONS];

// 手势类动作：arms 决定用哪只手做 IK，duration 是整段动作时长（毫秒）
export const GESTURES = {
  ...Object.fromEntries(GESTURE_PACK.map(({ id, arms, duration }) => [id, { arms, duration }])),
  // 理头发：不进动作菜单，只由待机调度触发（见 IDLE_MOTIONS）
  hairTuck: { duration: 2800, arms: "right" },
  cheer: { duration: 2800, arms: "both" },
  peace: { duration: 2600, arms: "right" },
  touchFace: { duration: 3600, arms: "right" },
  wave: { duration: 2600, arms: "right" },
};

// 手部 IK 目标（模型空间坐标）。左右分开写：对称手势两只手不能共用一个点。
// 下面这些数字是**按网格实测**定的，不是估的（量测脚本：tools/probe-surface.js）：
//   · 肩关节 y=9.61，手臂全伸 3.64
//   · 脸前表面 z≈2.0~2.6、裙摆前表面 z≈2.0~2.5
//   · 双马尾最宽 |x|≈4.95、裙摆最宽 |x|≈5.34
// 所以手既举不过头顶，也伸不到头发外侧（|x| 最多 ~3.9）；手势只能放在**身体前方**，
// 且 z 要比该高度的前表面再远 0.6 以上，否则整只手会陷进脸/裙子/马尾里。
export const GESTURE_TARGETS = {
  ...Object.fromEntries(GESTURE_PACK.map(({ id, target }) => [id, target])),
  // 摸脸：手掌贴合脸颊弧度，肘尖朝下，留出指腹与脸颊的间隙。
  touchFace: {
    R: { x: -1.24, y: 10.57, z: 2.23 },
    elbowDirR: { x: -.14, y: -1, z: .395 },
    palm: { x: .57, y: 0, z: -1 },
    handShape: "relaxed",
  },
  // 招手：手立在脸侧偏前，向外让开眼睛，手肘留有弯曲余量。
  // palm 朝 +Z = 掌面朝观众，招手才像"打招呼"而不是"挥胳膊"。
  wave: {
    R: { x: -2.69, y: 10.61, z: 2.25 },
    elbowDirR: { x: -.38, y: -1, z: .36 },
    palm: { x: 0, y: 0, z: 1 }, fingerR: m => ({ x: -.05 + (m.wristR || 0), y: 1, z: .39 }),
    handShape: "open",
  },
  // 猫爪打气：双拳从锁骨旁出发。肘尖朝下，掌心相对，让拇指露在两颊外。
  cheer: {
    R: { x: -2.26, y: 10, z: 2.34 },
    L: { x: 2.26, y: 10, z: 2.34 },
    elbowDirR: { x: -.33, y: -1, z: .39 }, elbowDirL: { x: .33, y: -1, z: .39 },
    palmR: { x: 1, y: 0, z: -.24 }, palmL: { x: -1, y: 0, z: -.24 },
    fingerR: m => ({ x: .14, y: 1, z: .68 - (m.wristR || 0) }),
    fingerL: m => ({ x: -.14, y: 1, z: .68 - (m.wristL || 0) }),
    handShape: "fist",
  },
  // 理头发：手抬到头侧（y=11.5 那一片）。掌心朝后贴着头发表面，
  // 所以间隙只有 0.33、扣掉手厚就是 0——和摸脸一样属于"本来就该贴上去"的动作，
  // 在测试的 minClearance 里豁免。
  hairTuck: {
    R: { x: -2.0, y: 11.5, z: 1.9 },
      // 贴合头侧的弧面，让拇指朝发梢，抬起和放下时都从同一方向转掌。
      elbowDirR: { x: -.2, y: -1, z: .47 },
      palm: { x: .8, y: 0, z: -1 },
    handShape: "relaxed",
  },
  // 剪刀手：手抬到脸侧偏前，掌心朝观众，手指比出"耶"。
  // 手型本身由 handShape 给出，位置只需要不糊进头发——间隙 1.02，够。
  peace: {
    R: { x: -2.38, y: 10.51, z: 2.31 },
    elbowDirR: { x: -.36, y: -1, z: .38 },
    fingerR: m => ({ x: .077 + (m.wristR || 0), y: 1, z: .358 }),
    palm: { x: 0, y: 0, z: 1 },
    handShape: "peace",
  },
  // 旧的跨手相遇点实验供腕部 QA 使用。菜单中的双手比心和单手比心由 HEART_GESTURES 注册。
  heart: {
    R: { x: -0.62, y: 9.95, z: 2.35 },
    L: { x: 0.62, y: 9.95, z: 2.35 },
    palmR: { x: -1, y: 0, z: 0 },
    palmL: { x: 1, y: 0, z: 0 },
    // 手指要"弯过去勾住"，不是伸直指向一个点：食指弯出一段弧，两个弧合起来
    // 才是心形的两个圆瓣。中指/无名指/小指收进掌心，拇指基本伸直，
    // 由下面的 meet 把它送到下方那个尖。
    handShape: "fist",
    // 拇指用相遇点：两只手互相收敛到中点（它的弯曲平面几乎只能横向动，
    // 硬指定绝对坐标够不到，量过差 0.46）。
    // seed = 从"已经弯着"的角度开始解，食指才弯成弧（形成两个圆瓣），
    // 而不是两条直线指向中点。
    meet: { index: { auto: true, seed: 0.55 }, thumb: { auto: true, seed: 0.2 } },
  },
};

// 手势静止态：没有任何手势在播放时的零值，取代原来的 sampleTouchFaceMotion(1)
export const GESTURE_REST = Object.freeze({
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

const GESTURE_SAMPLERS = {
  ...Object.fromEntries(GESTURE_PACK.map(({ id, sampler }) => [id, sampler])),
  cheer: sampleCheerMotion,
  hairTuck: sampleHairTuckMotion,
  peace: samplePeaceMotion,
  touchFace: sampleTouchFaceMotion,
  wave: sampleWaveMotion,
};

// 身体类动作也可以接管双手（IK）。手位同样是按网格实测定的：
//   · 跳：双手往前上方够，落在脸侧但不进头发
//   · 舞：双手叉腰，贴着腰侧
export const BODY_HANDS = {
  ...Object.fromEntries(BODY_PACK.filter(a => a.hands).map(a => [a.id, a.hands])),
  // 叉腰：手腕落在腰带上缘，五指斜向内下方顺着裙腰。
  dance: {
    R: { x: -2.17, y: 8.25, z: 1.79 },
    L: { x: 2.17, y: 8.25, z: 1.79 },
    elbowDirR: { x: -1.6, y: -.68, z: -.3 }, elbowDirL: { x: 1.6, y: -.68, z: -.3 },
    palmR: { x: 0.65, y: 0, z: -0.76 },
    palmL: { x: -0.65, y: 0, z: -0.76 },
    fingerR: { x: 0.78, y: -0.54, z: 0.36 },
    fingerL: { x: -0.78, y: -0.54, z: 0.36 },
    handShape: "hip",
  },
  // 跺脚：攥拳。这个动作没有手位 IK，只声明手型就够（pet.js 会推一个纯 shape 的 stage）
  stomp: { handShape: "fist" },
};

export function bodyHands(name) {
  return BODY_HANDS[name] || null;
}

// 待机微动作：**不进菜单**，空闲时随机播一段，叠在待机呼吸之上。
// 只声明曲线和时长，没有手位 IK / 手型——故意不做，免得手在待机时乱动。
export const IDLE_MOTIONS = {
  weightShift: { duration: 3400, sampler: sampleIdleShiftMotion },
  // emotion 是"顺带配个表情"：耸肩配无奈、后仰配犯困、理头发配脸红。
  // 缺 morph 时表情不会生效（morph 自检会单独报），动作本身照常播。
  shrug: { duration: 1900, sampler: sampleIdleShrugMotion, emotion: "omega" },
  lean: { duration: 2600, sampler: sampleIdleLeanMotion, emotion: "sleepy" },
  // 这条要走手部 IK，所以委托给手势系统（gesture 字段），自己没有曲线
  hairTuck: { duration: 2800, gesture: "hairTuck", emotion: "blush" },
  listen: { duration: 3100, sampler: sampleIdleListen },
  toeTap: { duration: 3200, sampler: sampleIdleToeTap },
  hum: { duration: 3900, sampler: sampleIdleHum, emotion: "smile" },
};

export const IDLE_MOTION_IDS = Object.keys(IDLE_MOTIONS);

// 一轮中每种微动作各播一次，跨轮也不连续重复。每次启动桌宠重新洗牌。
export function createIdlePicker(random = Math.random) {
  let last;
  const bag = [];
  return () => {
    if (!bag.length) {
      bag.push(...IDLE_MOTION_IDS);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag.length > 1 && bag.at(-1) === last) {
        const other = Math.floor(random() * (bag.length - 1));
        [bag[other], bag[bag.length - 1]] = [bag.at(-1), bag[other]];
      }
    }
    last = bag.pop();
    return last;
  };
}

export function idleMotion(name, progress) {
  const spec = IDLE_MOTIONS[name];
  return spec && spec.sampler ? spec.sampler(progress) : null;
}

// 这条微动作是不是委托给手势系统（要手部 IK）
export function idleMotionGesture(name) {
  const spec = IDLE_MOTIONS[name];
  return spec && spec.gesture ? spec.gesture : null;
}

// 播这条微动作时配哪个表情（没有就是 null）
export function idleMotionEmotion(name) {
  const spec = IDLE_MOTIONS[name];
  return spec && spec.emotion ? spec.emotion : null;
}

export function idleMotionDuration(name) {
  const spec = IDLE_MOTIONS[name];
  return spec ? spec.duration : 0;
}

// 身体类动作的静息通道（没有动作在播时用它，避免三处渲染各写一份零值）
export const BODY_REST = bodyRestPose();

// 身体类动作（腿脚/躯干驱动），sampler 输出与跺脚同一套通道。
// 鞠躬改成身体动作：手自然垂在身侧跟着躯干走，就不会再有"手插进裙子"的问题。
export const BODY_ACTIONS = {
  ...Object.fromEntries(BODY_PACK.map(({ id, duration, sampler }) => [id, { duration, sampler }])),
  dance: { duration: 4400, sampler: sampleDanceMotion },
  bow: { duration: 2400, sampler: sampleBowMotion },
  lookAround: { duration: 3200, sampler: sampleLookAroundMotion },
  // 只动头/躯干的三连（聊天气泡里"答应/拒绝/卖萌"用得上）
  nod: { duration: 1400, sampler: sampleNodMotion },
  shake: { duration: 1600, sampler: sampleShakeMotion },
  tilt: { duration: 2400, sampler: sampleTiltMotion },
};

// 预览、菜单和连播共用一份动作说明。曲线与手位仅在对应解算器里使用。
function gestureAction({ id, name, emotion, line, phase }) {
  return { id, name, emotion, line, phase, kind: "gesture", gesture: id };
}
export const CUTE_ACTIONS = CUTE_GESTURES.map(gestureAction);
export const INTERACTION_ACTIONS = INTERACTIONS.map(gestureAction);
export const HEART_ACTIONS = HEART_GESTURES.map(gestureAction);
const allCute = [...HEART_ACTIONS, ...CUTE_ACTIONS, ...INTERACTION_ACTIONS];
// 撒娇时手势由互动逻辑选取，保留原有菜单顺序和筛选项。
const requestActions = new Map(REQUEST_POSES.map(spec => [spec.id, gestureAction(spec)]));
export function gestureControlsArms(name) {
  // 单手手势的另一只手也由站姿控制，避免表情把空闲手臂拉成半个大字。
  return Object.hasOwn(GESTURES, name);
}
export const EXTRA_ACTIONS = [
  ...CLASSIC_GESTURES.map(gestureAction),
  ...BODY_PACK.map(({ id, name, emotion, line, phase }) =>
    ({ id, name, emotion, line, phase, kind: "body", action: id })),
];

// 菜单顺序：常用互动在前，原有点击/悬停动作在后
export const ACTIONS = [
  { id: "idle", kind: "idle", name: "自然待机", line: "先安静待机一会儿喵。" },
  { id: "wave", kind: "gesture", gesture: "wave", name: "招手打招呼", emotion: "smile", line: "主人好呀，塔菲在这里喵！" },
  { id: "peace", kind: "gesture", gesture: "peace", name: "剪刀手", emotion: "smile", line: "耶——拍好了喵！" },
  { id: "cheer", kind: "gesture", gesture: "cheer", name: "猫爪打气", emotion: "smile", line: "加油加油，塔菲陪着你喵！" },
  ...HEART_ACTIONS, ...CUTE_ACTIONS,
  ...EXTRA_ACTIONS,
  { id: "dance", kind: "body", action: "dance", name: "摇摆舞步", emotion: "star", line: "跟着节奏摇摆起来喵！" },
  { id: "bow", kind: "body", action: "bow", name: "鞠躬", emotion: "smile", line: "谢谢雏草姬支持喵！" },
  { id: "nod", kind: "body", action: "nod", name: "点头答应", emotion: "smile", line: "好喵，塔菲记住了！" },
  { id: "shake", kind: "body", action: "shake", name: "摇头拒绝", emotion: "tease", line: "不要就是不要喵～" },
  { id: "tilt", kind: "body", action: "tilt", name: "歪头卖萌", emotion: "omega", line: "嗯？主人刚才说什么喵？" },
  { id: "lookAround", kind: "body", action: "lookAround", name: "左右张望", emotion: "omega", line: "主人？刚才是不是有声音喵…" },
  { id: "spin", kind: "spin", name: "张臂转圈软着陆", emotion: "smile" },
  { id: "touch", kind: "gesture", gesture: "touchFace", name: "害羞摸脸", emotion: "blush", line: "别、别一直盯着看喵…" },
  { id: "stomp", kind: "stomp", name: "跺脚" },
  { id: "walk", kind: "walk", name: "开始 / 停止走动" },
  ...INTERACTION_ACTIONS,
];

export function actionById(id) {
  return requestActions.get(id) || ACTIONS.find((item) => item.id === id) || null;
}

// “新增”是单独的快捷入口，其余四个分组不重复。
const movement = new Set(["balance", "shuffle", "groove", "dance", "spin", "walk", "stomp"]);
export const ACTION_GROUPS = [
  { id: "all", name: "全部动作", items: ACTIONS },
  { id: "new", name: "新增动作", items: [...INTERACTION_ACTIONS, ...HEART_ACTIONS, ...CUTE_ACTIONS, ...EXTRA_ACTIONS] },
  { id: "cute", name: "可爱手势", items: allCute },
  { id: "hands", name: "互动手势", items: ACTIONS.filter(a => a.kind === "gesture" && !allCute.includes(a)) },
  { id: "dance", name: "舞步与运动", items: ACTIONS.filter(a => movement.has(a.id)) },
  { id: "daily", name: "日常反应", items: ACTIONS.filter(a => a.kind !== "gesture" && !movement.has(a.id)) },
];

export function gestureMotion(name, progress) {
  const sampler = GESTURE_SAMPLERS[name];
  return sampler ? sampler(progress) : null;
}

export function bodyMotion(name, progress) {
  const spec = BODY_ACTIONS[name];
  return spec ? spec.sampler(progress) : null;
}

export function gestureDuration(name) {
  const spec = GESTURES[name];
  return spec ? spec.duration : 0;
}

export function bodyDuration(name) {
  const spec = BODY_ACTIONS[name];
  return spec ? spec.duration : 0;
}
