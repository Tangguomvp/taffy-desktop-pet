import * as THREE from "three";
import { createDayRoom } from "./day-room.mjs";
import { SAVE_KEY, announceWish, createStrokeTracker, interact, parseSave, reaction, readSave } from "./play-state.mjs";
import { pop } from "./play-fx.mjs";
import { kissChance, stride, thanks } from "./affection.mjs";
import { createSeat, createHold, followTarget, TOUCH_SCALE, HAND_DELAY } from "./companion-behavior.mjs";
import { applySeatPose } from "./seat-pose.mjs";
import { applyHandHold } from "./hand-hold.mjs";
import { projectTouchZones, hitTouchZone } from "./touch-zones.mjs";
import { createMind } from "./companion-mind.mjs";
import { readMemories, remember, gameEvent } from "./companion-memory.mjs";
import { playOptions } from "./play-options.mjs";
import { createVisits } from "./visit-controller.mjs";
import { MMDLoader } from "three/addons/loaders/MMDLoader.js";
import {
  canStartAction,
  facingYawForDirection,
  sampleRestMotion,
  sampleSpinMotion,
  spinDuration,
  sampleWalkMotion,
  setLegRig,
} from "./motion.mjs";
import {
  ACTIONS,
  BODY_REST,
  GESTURE_REST,
  IDLE_MOTION_IDS,
  actionById,
  bodyDuration,
  bodyMotion,
  createIdlePicker,
  gestureDuration,
  gestureMotion as sampleGestureMotion,
  gestureControlsArms,
  idleMotion,
  idleMotionDuration,
  idleMotionEmotion,
  idleMotionGesture,
} from "./actions.mjs";
import { checkRig } from "./arm-ik.mjs";
import { applyMotionPose, sampleStompPose } from "./pose.mjs";
import { EMOTIONS, EMOTION_POSE } from "./expressions.mjs";
import { heartExpression } from "./heart-gestures.mjs";
import { hugInviteTime, hugReply } from "./hug-reply.mjs";
import { BASE_PMX, BUILTIN_OUTFITS, clothMaterials, createWardrobe } from "./wardrobe.mjs";
import { loadModel, loadTexture, prepareHands } from "./model-loader.mjs";
import { agentReaction } from "./agent-status.mjs";
import { planTap } from "./tap-plan.mjs";
import { CHAT_ACTIONS, parseChatReply } from "./chat-format.mjs";
import { BASE_MORPH_GROUPS, emotionMorphGroups, morphRigReport } from "./morph-rig.mjs";
import {
  materialInfo,
  materialReport,
  textureReport,
  texturesSettled,
  trackLoadErrors,
} from "./texture-rig.mjs";
import { addMotion, createActionFade, scaleMotion } from "./fade.mjs";
import { createSecondaryRig } from "./secondary.mjs";
import { createEyeRub, eyeCloseAmount, stepSleep } from "./sleep.mjs";
import { configureSound, playCue, playSound, preloadSounds, stopAllSounds } from "./sound.mjs";

const LINES = [
  { text: "关注塔菲谢谢喵。", emotion: "happy" },
  { text: "雏草姬今天也要好好吃饭喵。", emotion: "smile" },
  { text: "taffy 是来自 1885 年的王牌发明家喵。", emotion: "smug" },
  { text: "摸摸可以喵，但是不要捏脸喵。", emotion: "blush" },
  { text: "不要上班了，来看直播喵。", emotion: "star" },
  { text: "小菲柱就在你桌面上喵。", emotion: "ciya" },
  { text: "再点一下？taffy 还在喵。", emotion: "wink" },
  { text: "想和雏草姬贴贴喵。", emotion: "love" },
  { text: "今天的发明进度是一百分喵！", emotion: "happy" },
  { text: "要记得好好喝水喵。", emotion: "smile" },
  { text: "熬夜会变成熊猫喵，塔菲会担心的。", emotion: "sad" },
  { text: "肚子咕咕叫了，想吃布丁喵。", emotion: "perro" },
  { text: "被雏草姬摸摸头了喵～", emotion: "blush" },
  { text: "天气变冷了，要多穿衣服喵。", emotion: "hachu" },
  { text: "塔菲的螺丝刀在哪里喵…", emotion: "shock" },
  { text: "看直播的时候要开心喵。", emotion: "star" },
  { text: "休息一下，伸个懒腰喵。", emotion: "sleepy" },
  { text: "发明家也需要充电喵。", emotion: "sleepy" },
  { text: "想喝热乎乎的奶茶喵。", emotion: "love" },
  { text: "再摸的话要收费了喵！", emotion: "money" },
  { text: "不给摸，略略略喵～", emotion: "tease" },
  { text: "电脑先别看，看看塔菲喵！", emotion: "angry" },
  { text: "摸鱼时间到，一起摸喵！", emotion: "wink" },
  { text: "这个桌面已经是塔菲的了喵！", emotion: "smug" },
  { text: "尊嘟假嘟喵？", emotion: "omega" },
  { text: "不是哥们，这也要摸喵？", emotion: "angry" },
  { text: "家人们谁懂啊喵…", emotion: "cry" },
  { text: "塔菲已老实，求放过喵。", emotion: "sad" },
  { text: "栓Q喵，下次还来摸吗？", emotion: "tease" },
  { text: "芭比Q了喵，发明又失败了。", emotion: "shock" },
];

const CREDIT = "模型所属 永雏塔菲\n建模 Francesca\n绑定/表情 客官IIIII\n仅供个人自用喵";

const EMOTION_ALIAS = {
  happy: "happy", smile: "smile", laugh: "happy", joy: "happy",
  wink: "wink", blush: "blush", shy: "blush",
  surprised: "surprised", surprise: "surprised", wow: "surprised",
  angry: "angry", mad: "angry",
  sad: "sad", worried: "sad",
  love: "love", heart: "love",
  star: "star", tease: "tease",
  sleepy: "sleepy", tired: "sleepy",
  shock: "shock", smug: "smug",
  cry: "cry", money: "money",
  ciya: "ciya", hachu: "hachu", perro: "perro",
  glasses: "glasses", omega: "omega",
  idle: "idle", default: "idle", think: "think",
};

const EYE_LOCK = new Set(["happy", "wink", "hachu", "sleepy", "star", "love"]);
const MOUTH_HOLD = new Set(["tease", "perro", "smug", "omega", "angry", "ciya"]);
const VISEMES = ["あ", "い", "う", "え", "お"];
const MICRO_POOL = ["wink", "blush", "hachu", "star", "smile", "omega", "ciya", "perro", "tease", "glasses"];

let OUTFITS = BUILTIN_OUTFITS.slice();
const SPIN_LINES = [
  "转圈圈喵～",
  "发明家陀螺模式启动喵！",
  "看塔菲旋转跳跃喵！",
  "要转晕了喵…",
  "再转一圈给雏草姬看喵！",
];
const TWO_PI = Math.PI * 2;

// ---------- AI 对话 ----------
const SYSTEM_PROMPT = `你是永雏塔菲（Taffy），一位来自1885年的天才少女发明家，如今是一位虚拟主播，作为桌宠陪在主人身边。
人设：活泼可爱、自信满满、有点小傲娇，偶尔整活玩梗；你把粉丝称作"雏草姬"。
说话风格：句尾常用"喵"，自称"塔菲"，语气轻快俏皮，口语化、简短（一般30字以内），像和朋友发消息，不要用markdown、不要列点、不要长篇大论；可以偶尔提到发明、布丁、奶茶、直播、机械零件等话题。
你必须按这个格式回复，不要解释格式：
第一行：EMOTION:标签
第二行：ACTION:标签
第三行起：台词
EMOTION 只能选一个：happy,smile,wink,blush,surprised,angry,sad,love,star,tease,sleepy,shock,smug,cry,money,ciya,hachu,perro,glasses,omega,idle
根据内容和心情选最贴切的表情。被夸奖用 happy/love/blush，被欺负用 angry/sad，深夜用 sleepy，开玩笑用 tease/smug，吃惊用 surprised/shock。
只在台词合适时选一个动作，其他情况用 none。可选 ${CHAT_ACTIONS.join(",")},none。
点头答应用 nod，摇头拒绝用 shake，歪头卖萌用 tilt，庆祝成功用 highFive，想到点子用 eureka，送祝福用 offer，不知所措用 puzzled，礼貌致谢用 curtsy。
撒娇学猫咪用 kittenPaws，拉钩约定用 pinkyPromise，双手闪闪用 twinkle。
双手在胸前比心用 doubleHeart，脸旁单手比小心心用 singleHeart。比心时请用 smile，眨眼由动作控制。
飞吻用 blowKiss，想要抱抱用 askHug，犯困揉眼睛用 rubEyes。配合 smile，让动作控制眼神和嘴型。
例：
EMOTION:happy
ACTION:nod
好喵，塔菲记住了！`;

let chatOpen = false;
let chatKeyMode = false;
let chatHistory = [];
let chatBusy = false;

// 菜单的百分比与主进程 pet-scale.cjs 的 360px 基准一致。
function menuScale() {
  return Math.max(.5, Math.min(1.7, Math.round(window.innerWidth / 360 * 100) / 100));
}

const stage = document.getElementById("stage");
const loaderEl = document.getElementById("loader");
const bubbleEl = document.getElementById("bubble");
const menuEl = document.getElementById("menu");
const actionMenuEl = document.getElementById("actionMenu");
const outfitMenuEl = document.getElementById("outfitMenu");
const chatbarEl = document.getElementById("chatbar");
const chatInputEl = document.getElementById("chatInput");
const chatSendEl = document.getElementById("chatSend");
const chatCloseEl = document.getElementById("chatClose");

// ---------- 加载页控制 ----------
const loaderTextEl = loaderEl.querySelector("p");
const loaderStatusEl = loaderEl.querySelector(".loader-status");
const loaderProgressEl = loaderEl.querySelector(".loader-progress");
const loaderProgressFillEl = loaderEl.querySelector(".loader-progress-fill");

function setLoaderStatus(text) {
  if (loaderStatusEl) loaderStatusEl.textContent = text || "";
}

function setLoaderProgress(ratio) {
  if (!loaderProgressEl || !loaderProgressFillEl) return;
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  loaderProgressEl.classList.toggle("indeterminate", !(r > 0));
  if (r > 0) loaderProgressFillEl.style.width = `${Math.round(r * 100)}%`;
}

function hideLoader() {
  loaderEl.classList.add("fade-out");
  setTimeout(async () => {
    loaderEl.hidden = true;
    loaderEl.classList.remove("fade-out");
    pendingIgnoreReady = false;
    pendingButtons = 0;
    const point = await window.pet.loaderPointer?.();
    if (point && !pendingIgnoreReady) {
      pendingIgnoreX = point.x;
      pendingIgnoreY = point.y;
      pendingIgnoreReady = true;
    }
  }, 420);
}

function setLoaderError(text) {
  loaderEl.classList.add("error");
  if (loaderTextEl) loaderTextEl.textContent = text;
  setLoaderProgress(0);
  setLoaderStatus("");
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    // 不再保留 drawingBuffer：透明窗口的命中检测改走小尺寸 mask 缓冲，
    // 省掉每帧一次的全画面回读/拷贝（桌宠常驻，这一项最费电）
    preserveDrawingBuffer: false,
  });
} catch (err) {
  console.error("WebGL init failed", err);
  setLoaderError("WebGL 不可用，小菲钻不出来了喵…");
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

// 显卡驱动重置 / 远程桌面切换会丢 WebGL 上下文。丢一次小菲就变透明窗口，
// 与其静默卡死，不如提示一句后整页重载（节流 60s，避免驱动反复丢上下文时无限刷新）
renderer.domElement.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  try {
    const last = Number(sessionStorage.getItem("taffy-gl-lost-at") || 0);
    if (Date.now() - last > 60000) {
      sessionStorage.setItem("taffy-gl-lost-at", String(Date.now()));
      setTimeout(() => location.reload(), 2500);
    }
  } catch {}
});
renderer.domElement.addEventListener("webglcontextrestored", () => {
  try { location.reload(); } catch {}
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;
stage.appendChild(renderer.domElement);

const CHROMA = new THREE.Color(0x00ff01);
const colorTarget = new THREE.WebGLRenderTarget(1, 1, {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  // 离屏渲染没有默认的 MSAA，边缘会锯齿；开 4x 多采样后头发/裙边才顺滑
  samples: 4,
});
colorTarget.texture.colorSpace = THREE.SRGBColorSpace;

// 命中检测用的小 mask：每帧把抠像结果多画一遍到 256²，pointermove 时只读这里
const MASK_SIZE = 256;
const maskTarget = new THREE.WebGLRenderTarget(MASK_SIZE, MASK_SIZE, {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  depthBuffer: false,
  stencilBuffer: false,
});

const quadScene = new THREE.Scene();
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const keyMat = new THREE.ShaderMaterial({
  transparent: true,
  // 片元已经乘过 alpha（预乘），混合也要按预乘来，否则半透明边缘会被再压暗一圈
  premultipliedAlpha: true,
  depthTest: false,
  uniforms: {
    tDiffuse: { value: colorTarget.texture },
    chroma: { value: CHROMA },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec3 chroma;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // 绿幕占比：MSAA 之后边缘像素是「角色 + 绿幕」的混合，靠绿色分量估算覆盖率
      float key = c.g - max(c.r, c.b);
      float a = 1.0 - smoothstep(0.10, 0.52, key);
      if (a < 0.02) discard;
      // 用已知的绿幕颜色把混进去的绿反解掉，边缘就不会留绿边
      vec3 f = clamp((c - (1.0 - a) * chroma) / max(a, 0.08), 0.0, 1.0);
      gl_FragColor = vec4(f * a, a);
    }
  `,
});
quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), keyMat));

function resizeTargets() {
  const w = Math.max(1, Math.floor(window.innerWidth * renderer.getPixelRatio()));
  const h = Math.max(1, Math.floor(window.innerHeight * renderer.getPixelRatio()));
  colorTarget.setSize(w, h);
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 13.2, 28);
camera.lookAt(0, 10.4, 0);

scene.add(new THREE.AmbientLight(0xfff4ea, 0.95));
scene.add(new THREE.HemisphereLight(0xffe8d8, 0x7a5360, 1.25));
const key = new THREE.DirectionalLight(0xfff3e8, 1.7);
key.position.set(-6, 18, 14);
scene.add(key);
const rim = new THREE.DirectionalLight(0xffb7c8, 0.45);
rim.position.set(8, 10, -8);
scene.add(rim);

let mesh = null;
let secondaryRig = null;
// 绑定模型时算出来的自检结果：骨架（核心骨 + 手部骨）+ 表情 morph
let rigReport = {
  ok: true,
  core: null,
  hand: null,
  morph: null,
  problems: [],
  warnings: [],
};
let morphIndex = {};
let clock = new THREE.Clock();
let talkingUntil = 0;
let blinkUntil = 0;
let nextBlink = 1.5;
let lastLine = -1;
let dragging = false;
let dragMoved = false;
let lastScreen = null;
let pressPoint = null;

// 缓慢拖动时单帧位移很小，快速拖动又可能在松手前没有收到移动事件。
// 以按下位置为准，窗口跟随鼠标移动时仍能通过屏幕坐标判断。
function movedFromPress(event) {
  if (!pressPoint) return false;
  return Math.hypot(event.screenX - pressPoint.screenX, event.screenY - pressPoint.screenY) > 3 ||
    Math.hypot(event.clientX - pressPoint.clientX, event.clientY - pressPoint.clientY) > 3;
}
let menuOpen = false;
let actionMenuOpen = false;
let outfitMenuOpen = false;
let outfitIndex = 0;
let wardrobe = null;
let outfitToken = 0;
let pendingOutfit = null;
let currentPmxKey = "1883";
let petStarted = false;
const loadManager = new THREE.LoadingManager();
// 贴图请求失败的 URL：和材质自检配合，抓"白模"这种不报错的问题
const textureLoadErrors = trackLoadErrors(loadManager);
loadManager.onProgress = (url, loaded, total) => {
  if (total <= 0) return;
  setLoaderProgress(loaded / total);
  setLoaderStatus(`正在加载  ${loaded} / ${total}`);
};
loadManager.onLoad = async () => {
  setLoaderProgress(1);
  setLoaderStatus("马上就好喵！");
  if (petStarted || !mesh) return;
  petStarted = true;
  // 松手前保持卡片和抓取位置稳定，避免在指针下突然变成小菲。
  setLoaderStatus("准备好啦！");
  await window.pet.loaderDone?.();
  wardrobe = createWardrobe({ base: mesh, loadModel, loadTexture, bind: bindMesh });
  restoreOutfit();
  hideLoader();
  lastInteract = performance.now();
  visits.arm(lastInteract);
  scheduleAutoWalk(lastInteract);
  nextMicro = performance.now() / 1000 + 10 + Math.random() * 6;
  speak(recordDay() || "关注塔菲谢谢喵。", "happy", 2600);
  tick();
};
const pmxLoader = new MMDLoader(loadManager);
let hoverSolid = false;
let hoverSince = 0;
let hoverGestured = false;
let lastPointer = { nx: 0, ny: 0, inside: false };
let look = { y: 0, x: 0 };
let nextMicro = 12;
// 随机小表情一共跑过几次（只给 QA 判断"睡着时它有没有偷偷跑起来"）
let microCount = 0;
// 这一帧真正用在姿态上的待机/睡意通道（只给 QA 断言"曲线真的混进去了"）
let lastRest = { breath: 0, headX: 0, centerY: 0 };
let lastInteract = 0;
let morphDesired = {};
let morphCurrent = {};
let emotion = { name: "idle", until: 0, intensity: 0.45 };
let poseCur = { headX: 0, headY: 0, headZ: 0, upperX: 0, bounce: 0, armR: 0, armL: 0, elbow: 0 };
let lastTap = 0;
let pokeStreak = 0;
let lastPokeAt = 0;
let spin = { playing: false, start: 0, duration: 0, from: 0, delta: 0, yaw: 0 };
// 转圈期间和刚转完这段时间，把头发跟随压住：快速自转会让弹簧被拉满，
// 停下来那一下甩得又大又硬，反而是全片最不自然的地方
let spinDriveUntil = 0;
let gesture = { name: "", start: 0, duration: 0, reply: null, inviting: false };

function currentGesture(progress) {
  const elapsed = progress * gesture.duration;
  if (gesture.reply) return gesture.reply.sample(elapsed);
  if (gesture.inviting) progress = hugInviteTime(elapsed) / gestureDuration("askHug");
  return sampleGestureMotion(gesture.name, progress);
}
let stomp = { playing: false, start: 0, duration: 1000 };
let bodyAct = { name: "", start: 0, duration: 0 };
// 待机微动作（不进菜单）：空闲时随机播一小段，只叠在待机上，不参与动作互斥
let idleAct = { name: "", start: 0, duration: 0 };
const pickIdleMotion = createIdlePicker();
let nextIdleAt = 0;
// 动作被打断时的淡出（见 ./fade.mjs）。所有离散动作曲线在 p=0/p=1 都归零，所以
// "自然播完"本来不跳；但中途被点新动作打断时旧动作会直接归零，那一帧就是硬切。
const actionFade = createActionFade();
let walker = {
  active: false,
  manual: false,
  direction: -1,
  blend: 0,
  facingYaw: 0,
  fading: false,
  startedAt: 0,
  stopAt: 0,
  nextAutoAt: Infinity,
  lastStepAt: 0,
  stepPending: false,
  stepError: 0,
  brisk: false,
  generation: 0,
  distToEdge: Infinity,
  glanceY: 0,
};
let walkWasActiveOnMenuOpen = false;
let wallBumpRestart = null;

function readWalkMode() {
  try {
    return localStorage.getItem("taffy-walk-mode") === "1";
  } catch {
    return false;
  }
}

let walkModeEnabled = readWalkMode();

// 打瞌睡 / 睡觉：stage 由 idleMs 决定，blend 是它作用在姿态上的权重
let sleep = { stage: "awake", blend: 0, forceIdleMs: null };
const eyeRub = createEyeRub();
let companion = playOptions();
const seat = createSeat(), hand = createHold(), mind = createMind();
const handHint = document.getElementById("handHint");
let settingsReady = false, memoryDay = "", handCandidate = null, seatVisible = false;
let offerAfter = 0;
let lastDayCheck = 0, lastTouch = "", replaying = false;
function recordDay() {
  if (!settingsReady || !petStarted || !companion.memories) return;
  const day = new Date().toDateString();
  if (day === memoryDay) return;
  memoryDay = day;
  return remember("day", companion)?.line;
}

function respond(type, detail) {
  if (settingsReady) dayRoom.celebrate(type, detail);
  const memory = settingsReady ? remember(type, companion, detail) : null;
  const feeling = mind.react(type, companion, detail);
  return { ...feeling, line: memory?.line || feeling?.line };
}

// 构建戳：用来判断"你跑的是不是最新代码"。改动作/声音逻辑时一起改，
// npm run doctor 会把它打出来。
const BUILD_STAMP = "loader-drag";

// 显示与声音（由主进程的设置驱动）
let appearance = {
  scale: 1,
  opacity: 1,
  soundVolume: 0.7,
  soundMuted: false,
  soundVoice: true,
  gaze: true,
};
// 全局光标方向：主进程 90ms 轮询一次送来，没在悬停时当视线目标
let gaze = { nx: 0, ny: 0 };
// AI 代理状态去重：同一状态重复上报只更新气泡，不重复播动作
let lastAgentState = "";

function applyAppearance(settings) {
  if (!settings) return;
  const old = companion;
  companion = playOptions({ ...companion, ...settings });
  settingsReady = true;
  dayRoom.configure(companion);
  if (menuOpen) refreshSnacks(settings.scale);
  if (old.personality !== companion.personality || old.emotionStrength !== companion.emotionStrength) mind.reset();
  if (!companion.handHold) releaseHand();
  if (!companion.autoSeat || old.seatDelay !== companion.seatDelay) standUp(true);
  if (!companion.memories) memoryDay = "";
  visits.configure(settings.visitMode, performance.now(), companion.visitPace, companion);
  if (Number.isFinite(settings.scale)) appearance.scale = settings.scale;
  if (Number.isFinite(settings.opacity)) appearance.opacity = settings.opacity;
  if (Number.isFinite(settings.soundVolume)) appearance.soundVolume = settings.soundVolume;
  if (typeof settings.soundMuted === "boolean") appearance.soundMuted = settings.soundMuted;
  if (typeof settings.soundVoice === "boolean") appearance.soundVoice = settings.soundVoice;
  if (typeof settings.gaze === "boolean") appearance.gaze = settings.gaze;
  if (stage) stage.style.opacity = String(appearance.opacity);
  configureSound({
    volume: appearance.soundVolume,
    muted: appearance.soundMuted,
    voice: appearance.soundVoice,
  });
}

// AI 编程代理状态：由主进程的本地接口驱动（见 docs/COMPANION.md）
function handleAgentStatus(state, text) {
  const reaction = agentReaction(state);
  if (!reaction) {
    console.info("taffy: 收到未知的 AI 状态 " + JSON.stringify(state));
    return;
  }
  if (reaction.state === lastAgentState) return;
  lastAgentState = reaction.state;
  // AI 状态是"有事发生了"：睡着的时候要醒过来办事，不能闭着眼睛挥手
  noteInteraction(performance.now());
  // 先跑动作、后设表情：runAction 会用动作自带的表情覆盖当前表情，
  // 顺序反了的话"出错应该生气"会被摇头自带的 tease 顶掉。
  if (reaction.action) {
    const now = actionState();
    const busy = companionsBusy() || now.gesture || now.action || now.spin || now.stomp || now.walk;
    if (!busy) runAction(reaction.action);
  }
  if (EMOTIONS[reaction.emotion]) setEmotion(reaction.emotion, 4200, 0.9, false);
  else console.warn("taffy: AI 状态映射的表情不存在 " + reaction.emotion);
  const line = String(text || "").trim() || reaction.line;
  if (line) showBubble(line, 3000);
  const cue = reaction.state === "done" ? "done" : reaction.state === "error" ? "error" : "tap";
  playCue(cue, 0.6);
}

function walkModeLabel() {
  return walkModeEnabled ? "待机散步：开" : "待机散步：关";
}

function syncWalkModeButton() {
  const btn = document.getElementById("walkModeBtn");
  if (btn) btn.textContent = walkModeLabel();
}

syncWalkModeButton();

function setWalkMode(enabled, announce = true, persist = true) {
  walkModeEnabled = Boolean(enabled);
  try {
    localStorage.setItem("taffy-walk-mode", walkModeEnabled ? "1" : "0");
  } catch {}
  syncWalkModeButton();
  if (persist && window.pet && typeof window.pet.setSettings === "function") {
    window.pet.setSettings({ walkMode: walkModeEnabled }).catch(() => {});
  }
  if (!walkModeEnabled) {
    if (walker.active && !walker.manual && !walker.brisk) stopWalking(false);
    walker.nextAutoAt = Infinity;
    if (announce) speak("待机散步关掉了喵，塔菲先待着。", "smile", 2600);
    return walkModeEnabled;
  }
  scheduleAutoWalk();
  if (announce) speak("待机散步打开了喵，闲着一会儿才会自己走走。", "happy", 2800);
  return walkModeEnabled;
}

function scheduleAutoWalk(now = performance.now()) {
  if (!walkModeEnabled) {
    walker.nextAutoAt = Infinity;
    return;
  }
  walker.nextAutoAt = now + 15000 + Math.random() * 15000;
}

function stopWalking(reschedule = true) {
  walker.generation++;
  walker.stepPending = false;
  if (wallBumpRestart) {
    clearTimeout(wallBumpRestart);
    wallBumpRestart = null;
  }
  walker.active = false;
  walker.manual = false;
  walker.stopAt = 0;
  walker.distToEdge = Infinity;
  if (reschedule) scheduleAutoWalk();
}

// 曲线输出 + 被打断动作的残影。没有残影时原样返回，不产生多余对象。
function withFade(motion, slot) {
  const residual = actionFade.get(slot);
  if (!residual) return motion;
  return addMotion(motion, scaleMotion(residual.motion, residual.weight));
}

// 把手势 / 身体动作按当前进度采一帧冻住，交给 actionFade 淡出。
// spec 记下"这是哪个动作"：淡出期间手臂 IK 还要靠它解手位，否则手会在打断那一帧弹回 base。
function captureInterruptedActions(now = performance.now()) {
  if (gesture.name && now < gesture.start + gesture.duration) {
    const u = Math.max(0, Math.min(1, (now - gesture.start) / Math.max(1, gesture.duration)));
    const m = currentGesture(u);
    // 手还没抬起来（或已经收回）就没有淡出的必要
    if (m && (m.weight || 0) > 0.002) {
      actionFade.capture("gesture", m, { kind: "gesture", name: gesture.name, progress: u });
    }
  }
  if (bodyAct.name && now < bodyAct.start + bodyAct.duration) {
    const u = Math.max(0, Math.min(1, (now - bodyAct.start) / Math.max(1, bodyAct.duration)));
    const m = bodyMotion(bodyAct.name, u);
    if (m) actionFade.capture("body", m, { kind: "body", name: bodyAct.name });
  }
  if (!bodyAct.name && idleAct.name && now < idleAct.start + idleAct.duration) {
    const u = Math.max(0, Math.min(1, (now - idleAct.start) / Math.max(1, idleAct.duration)));
    const m = idleMotion(idleAct.name, u);
    if (m) actionFade.capture("body", m, { kind: "body", name: idleAct.name });
  }
  if (stomp.playing && now < stomp.start + stomp.duration) {
    const u = Math.max(0, Math.min(1, (now - stomp.start) / Math.max(1, stomp.duration)));
    actionFade.capture("stomp", sampleStompPose(u));
  }
  if (spin.playing) {
    const u = Math.max(0, Math.min(1, (now - spin.start) / Math.max(1, spin.duration)));
    // turns 不冻结：转圈的朝向由 updateSpin 的 yaw 自己衰减收回，这里只管躯干和手臂
    actionFade.capture("spin", { ...sampleSpinMotion(u), turns: 0 });
  }
}

function clearDiscreteActions() {
  // 动作被打断时，它的声音也要跟着断——否则会出现"动作停了、台词还在念"
  stopAllSounds();
  // 必须先冻结再清零：顺序反了就又会跳变
  captureInterruptedActions();
  gesture.name = "";
  gesture.reply = null;
  gesture.inviting = false;
  bodyAct.name = "";
  idleAct.name = "";
  stomp.playing = false;
  spin.playing = false;
  // 只沿最近的方向归位，打断第二圈时不会再倒转一整圈。
  spin.yaw = Math.atan2(Math.sin(spin.yaw), Math.cos(spin.yaw));
}

function stopAllActions() {
  stopWalking();
  clearDiscreteActions();
  // 走路姿态不直接清零：交给 updateWalking 快速衰减，动作之间才有过渡
  walker.fading = walker.blend > 0.001;
}

function restartHoverHold(now = performance.now()) {
  hoverGestured = false;
  hoverSince = hoverSolid ? now : 0;
}

function noteInteraction(now = performance.now(), keepWish = false) {
  dayRoom.cancel();
  standUp(true);
  releaseHand();
  replaying = false;
  if (!keepWish && visits.current) visits.cancel(now);
  visits.arm(now);
  lastInteract = now;
  // 用户刚互动过，别马上又开始自己动
  nextIdleAt = now + 9000 + Math.random() * 9000;
  stopWalking(false);
  scheduleAutoWalk(now);
  restartHoverHold(now);
}

function actionState(now = performance.now()) {
  return {
    spin: spin.playing,
    gesture: Boolean(gesture.name && now < gesture.start + gesture.duration),
    action: Boolean(bodyAct.name && now < bodyAct.start + bodyAct.duration),
    stomp: Boolean(stomp.playing && now < stomp.start + stomp.duration),
    walk: walker.active,
  };
}

function startWalking({ manual = false } = {}) {
  if (!mesh || dragging) return false;
  if (!manual && !walkModeEnabled) return false;
  const now = performance.now();
  if (manual) clearDiscreteActions();
  if (!canStartAction(actionState(now), "walk")) return false;
  walker.active = true;
  walker.generation++;
  walker.stepError = 0;
  walker.brisk = false;
  walker.manual = Boolean(manual);
  walker.startedAt = now;
  // 步频放慢后单位时间走得更短，自动散步的时间相应拉长
  walker.stopAt = manual ? Infinity : now + 11000 + Math.random() * 7000;
  walker.lastStepAt = now - 34;
  walker.stepPending = false;
  walker.nextAutoAt = Infinity;
  setEmotion("smile", manual ? 2400 : 1800, 0.8, false);
  restartHoverHold(now);
  return true;
}

function startStomp() {
  if (!mesh || dragging) return false;
  stopWalking(false);
  const now = performance.now();
  if (!canStartAction(actionState(now), "stomp")) return false;
  stomp.playing = true;
  stomp.start = now;
  playCue("stomp", 0.9);
  setEmotion("angry", stomp.duration + 350, 1, false);
  showBubble("哼！再摸塔菲就跺脚了喵！", 2200);
  scheduleAutoWalk(now);
  restartHoverHold(now);
  return true;
}

// 撞到工作区边界：跺脚发泄 + auto-walk 跺完立刻反向走回去。
// manual-walk 跺完就停，等用户重新点（不自动恢复，避免"点了走又自己走回来"）。
function bounceOffWall() {
  if (!mesh || dragging || !walker.active) return false;
  if (wallBumpRestart) {
    clearTimeout(wallBumpRestart);
    wallBumpRestart = null;
  }
  const wasManual = walker.manual;
  const now = performance.now();
  stopWalking(false);
  if (!canStartAction(actionState(now), "stomp")) {
    if (!wasManual) scheduleAutoWalk(now);
    return false;
  }
  stomp.playing = true;
  stomp.start = now;
  setEmotion("angry", stomp.duration + 350, 1, false);
  showBubble("哼！撞到墙了喵！", 2000);
  if (!wasManual) {
    // 跺脚结束后立刻反向走回去
    wallBumpRestart = setTimeout(() => {
      wallBumpRestart = null;
      if (!mesh || dragging) return;
      // 跺脚期间如果用户做了别的动作，就不自动恢复了
      if (stomp.playing || spin.playing || gesture.name) {
        scheduleAutoWalk(now);
        return;
      }
      startWalking({ manual: false });
    }, stomp.duration + 300);
  } else {
    scheduleAutoWalk(now);
  }
  return true;
}

function wrapYaw(y) {
  const m = ((y % TWO_PI) + TWO_PI) % TWO_PI;
  return m < 0.002 || m > TWO_PI - 0.002 ? 0 : m;
}

function currentSpinYaw(now) {
  if (!spin.playing) return spin.yaw;
  const u = Math.min(1, (now - spin.start) / Math.max(1, spin.duration));
  return spin.from + spin.delta * sampleSpinMotion(u).turns;
}

function startSpin(turns = 1, duration) {
  if (!mesh || dragging) return false;
  const now = performance.now();
  if (!canStartAction(actionState(now), "spin")) return false;
  const n = Math.max(1, Math.round(turns));
  const current = currentSpinYaw(now);
  const mod = wrapYaw(current);
  const remain = mod < 0.03 ? n * TWO_PI : TWO_PI - mod + (n - 1) * TWO_PI;
  spin.playing = true;
  playSound("swoosh", 0.7);
  spin.from = current;
  spin.delta = remain;
  spin.start = now;
  spin.duration = duration || 1000 * spinDuration(remain / TWO_PI);
  lastInteract = now;
  setEmotion(actionById("spin").emotion, spin.duration + 250, 1, true);
  const line = SPIN_LINES[Math.floor(Math.random() * SPIN_LINES.length)];
  showBubble(line, Math.min(spin.duration + 500, 2800));
  restartHoverHold(now);
  return true;
}

// 手势目标点、IK 与动作清单见 ./actions.mjs 与 ./arm-ik.mjs（三处渲染共用）


function acceptHug(now) {
  if (replaying) return false;
  if (gesture.name !== "askHug" || now >= gesture.start + gesture.duration) return false;
  if (gesture.reply) return true; // 连点不会二次结算，也不会提前结束这趟来访
  const wish = gesture.inviting ? visits.asking() : null;
  const elapsed = wish ? hugInviteTime(now - gesture.start) : now - gesture.start;
  const reply = hugReply(elapsed);
  if (!reply) return false;

  gesture.inviting = false;
  gesture.start = now - elapsed;
  gesture.reply = reply;
  gesture.duration = reply.duration;
  lastTap = 0;
  noteInteraction(now, !!wish);
  if (wish) visits.finish(now, true);
  const change = interact("body");
  const bonus = change.bond ? ` 亲密度 +${change.bond}` : "";
  const replyMood = respond("hug", { requested: !!wish });
  const line = change.unlock ? `解锁「${change.unlock.trick}」啦！`
    : replyMood.line || (wish ? thanks(wish)[1] : "抱住啦，暖乎乎的喵～");
  setEmotion("smile", reply.duration - elapsed + 220, 1, false);
  showBubble(line + bonus, 2050);
  const { x, y, r } = headRegion();
  pop(document.body, x, y + .49 * r, "head");
  playSound("purr", .54);
  return true;
}

function onTap() {
  const now = performance.now();
  if (acceptHug(now)) return;
  noteInteraction(now);
  // 先把"这一次点击到底该干什么"算出来，再只播那一个 cue。
  // 顺序反了（先播 tap 再升级）会让「谢谢喵」和跺脚的「不不不」叠在一起。
  const plan = planTap({ now, lastTap, pokeStreak, lastPokeAt });
  lastTap = plan.next.lastTap;
  pokeStreak = plan.next.pokeStreak;
  lastPokeAt = plan.next.lastPokeAt;
  // 只有 plan.cue 非 null 才播：跺脚/转圈的声音由动作自己负责，播两遍就是叠音
  if (plan.cue) playCue(plan.cue, 0.9);

  if (plan.kind === "spin") {
    stopAllActions();
    startSpin(Math.random() < 0.45 ? 2 : 1);
    return;
  }
  if (plan.kind === "stomp") {
    stopAllActions();
    startStomp();
    if (pokeStreak >= 8) speak("再摸塔菲要爆炸了喵！！", "shock", 3600);
    else speak("不是哥们，这也要摸喵？", "angry", 3200);
    return;
  }
  if (plan.kind === "warn") {
    speak("再摸的话要收费了喵！", "money", 3000);
    return;
  }
  const response = respond("body");
  if (response.action && runAction(response.action)) {
    setEmotion(response.emotion, 2300, .56 + response.intensity * .5, false);
    showBubble(response.line, 2300);
  } else {
    const line = randomLine();
    speak(line.text, line.emotion, 3200);
  }
}

function startGesture(name) {
  if (!mesh || dragging) return false;
  const duration = gestureDuration(name);
  if (!duration) return false;
  const now = performance.now();
  if (!canStartAction(actionState(now), "gesture")) return false;
  gesture.name = name;
  gesture.reply = null;
  gesture.inviting = false;
  gesture.start = now;
  gesture.duration = duration;
  if (name === "touchFace") {
    setEmotion("blush", duration + 400, 1, false);
    playCue("touch", 0.95);
  }
  if (name === "peace") playCue("peace", 0.8);
  return true;
}

// 身体类动作（跳 / 跳舞）：腿脚驱动，和手势、转圈、跺脚互斥
function startBodyAction(name) {
  if (!mesh || dragging) return false;
  const duration = bodyDuration(name);
  if (!duration) return false;
  const now = performance.now();
  if (!canStartAction(actionState(now), "action")) return false;
  stopWalking(false);
  bodyAct.name = name;
  bodyAct.start = now;
  bodyAct.duration = duration;
  scheduleAutoWalk(now);
  return true;
}

// 聊天动作只驱动骨骼，保留原回复的气泡和表情。
function playChatAction(id) {
  const spec = actionById(id);
  if (!spec || !CHAT_ACTIONS.includes(id)) return false;
  if (!mesh || dragging) return false;
  // 先把自动散步停掉，否则走路会挡住动作；别的离散动作正在演就让它演完
  stopWalking(false);
  const started = spec.kind === "gesture" ? startGesture(spec.gesture) : startBodyAction(spec.action);
  if (started && gestureControlsArms(spec.gesture)) emotion.ownArms = true;
  // 靠脸的动作已按头部姿态校准，聊天表情额外的抬头或低头会把手送进脸里。
  if (started && ["blowKiss", "rubEyes", "askHug"].includes(id)) {
    setEmotion(spec.emotion, gesture.duration, 1, false);
  }
  return started;
}

// 右键菜单、托盘和动作预览共用这个入口。
function runAction(id, keepWish = false) {
  const spec = actionById(id);
  if (!spec) return false;
  const stopWalk = spec.kind === "walk" && walker.active;
  noteInteraction(performance.now(), keepWish);
  stopAllActions();
  if (stopWalk) return true;
  if (spec.kind === "idle") {
    setEmotion("idle", 1200, 0.55, false);
    showBubble(spec.line || "先安静待机一会儿喵。", 1800);
    return true;
  }
  if (spec.kind === "spin") return startSpin(1);
  if (spec.kind === "stomp") return startStomp();
  if (spec.kind === "walk") {
    const started = startWalking({ manual: true });
    if (started) showBubble("塔菲去散步啦喵～", 2000);
    return started;
  }
  const duration =
    spec.kind === "gesture" ? gestureDuration(spec.gesture) : bodyDuration(spec.action);
  const started =
    spec.kind === "gesture" ? startGesture(spec.gesture) : startBodyAction(spec.action);
  if (!started) return false;
  if (spec.emotion) setEmotion(spec.emotion, duration + 400, 1, false);
  if (spec.line) showBubble(spec.line, Math.min(duration + 400, 3200));
  return true;
}

function updateSpin(now) {
  if (!spin.playing) {
    return sampleSpinMotion(0);
  }
  const u = Math.min(1, (now - spin.start) / Math.max(1, spin.duration));
  const motion = sampleSpinMotion(u);
  spin.yaw = spin.from + spin.delta * motion.turns;
  if (u >= 1) {
    spin.playing = false;
    spin.yaw = 0;
  }
  // 注意：转圈期间也要带上 walker.facingYaw，否则刚走过路（朝左）再转圈，
  // 会先瞬间转正、转完再瞬间转回去——那一下"扭"跟动作曲线无关，是这里漏了朝向
  if (mesh) mesh.rotation.y = walker.facingYaw + spin.yaw;
  return motion;
}

function showBubble(text, ms = 3200) {
  bubbleEl.hidden = false;
  bubbleEl.textContent = text;
  talkingUntil = performance.now() + Math.min(ms, 2800);
  window.setTimeout(() => {
    if (performance.now() >= talkingUntil - 16 && bubbleEl.textContent === text) bubbleEl.hidden = true;
  }, ms);
}

function normalizeEmotion(name) {
  const key = String(name || "").trim().toLowerCase();
  return EMOTION_ALIAS[key] || "smile";
}

function setEmotion(name, durationMs = 2800, intensity = 1, fromUser = true) {
  const id = EMOTIONS[name] ? name : normalizeEmotion(name);
  emotion.name = EMOTIONS[id] ? id : "idle";
  emotion.until = performance.now() + durationMs;
  emotion.intensity = intensity;
  // 表情会比手势多停留一会儿，收手后也不重复抬臂。
  emotion.ownArms = gestureControlsArms(gesture.name);
  if (fromUser) lastInteract = performance.now();
}

function speak(text, name, ms = 3200) {
  setEmotion(name, ms, 1, true);
  showBubble(text, ms);
}

function parseEmotionReply(raw) {
  const parsed = parseChatReply(raw);
  const text = parsed.text || String(raw || "").trim();
  const emotion = parsed.emotionRaw ? normalizeEmotion(parsed.emotionRaw) : inferEmotion(text);
  return { emotion, text, action: parsed.action };
}

function inferEmotion(text) {
  const s = String(text || "");
  if (/生气|哼|讨厌|收费|爆炸/.test(s)) return "angry";
  if (/哭|难过|担心|老实/.test(s)) return "sad";
  if (/爱|喜欢|贴贴|心动/.test(s)) return "love";
  if (/惊喜|哇|！{2,}|发明进度/.test(s)) return "surprised";
  if (/困|睡|充电|懒腰/.test(s)) return "sleepy";
  if (/钱|收费|布丁/.test(s)) return "money";
  if (/略略略|舌头|不给摸/.test(s)) return "tease";
  if (/星|直播/.test(s)) return "star";
  if (/害羞|摸摸|捏/.test(s)) return "blush";
  if (/失败|芭比Q|螺丝刀/.test(s)) return "shock";
  return "smile";
}

function idleEmotionByHour() {
  const h = new Date().getHours();
  if (h < 6 || h >= 23) return "sleepy";
  if (h < 11) return "smile";
  if (h >= 18) return "blush";
  return "idle";
}

function wantMorph(name, value) {
  if (!name) return;
  const v = Math.max(0, Math.min(1, value));
  morphDesired[name] = Math.max(morphDesired[name] || 0, v);
}

function flushMorphs(dt) {
  if (!mesh || !mesh.morphTargetInfluences) return;
  const names = new Set([...Object.keys(morphDesired), ...Object.keys(morphCurrent)]);
  for (const name of names) {
    const target = morphDesired[name] || 0;
    const cur = morphCurrent[name] || 0;
    let speed = 9;
    if (name === "まばたき" || name === "眨眼" || name === "blink" || name === "ウィンク") speed = 26;
    else if (VISEMES.includes(name) || name === "口") speed = 16;
    const k = 1 - Math.exp(-dt * speed);
    const next = cur + (target - cur) * k;
    morphCurrent[name] = next < 0.003 ? 0 : next;
    setMorph(name, morphCurrent[name]);
    morphDesired[name] = 0;
  }
}

let footDockHeight = 0;

function layoutPetView() {
  const foot = chatOpen ? footDockHeight : 0;
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, Math.floor(window.innerHeight - foot));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  resizeTargets();
  if (mesh) fitCamera();
}

function applyFootDockClass(height) {
  footDockHeight = Math.max(0, Number(height) || 0);
  document.body.style.setProperty("--foot-dock", `${footDockHeight}px`);
  document.body.classList.toggle("foot-dock", footDockHeight > 0);
}

function placeContextMenu(clickX, clickY) {
  const pad = 8;
  const w = menuEl.offsetWidth;
  const h = menuEl.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // 往点击点上方、外侧展开，落在头顶留白里，而不是盖在身上
  let top = clickY - h - 8;
  if (top < pad) top = clickY + 8;
  if (top + h > vh - pad) top = Math.max(pad, vh - h - pad);

  let left = clickX >= vw / 2 ? clickX - w - 8 : clickX + 8;
  if (left < pad) left = pad;
  if (left + w > vw - pad) left = Math.max(pad, vw - w - pad);

  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;
}

async function openChat(mode) {
  noteInteraction();
  chatKeyMode = mode === "key";
  chatOpen = true;
  chatInputEl.placeholder = chatKeyMode
    ? "粘贴 DeepSeek API Key（sk-...）后按回车喵"
    : "和塔菲说点什么喵…";
  chatInputEl.value = "";
  window.pet.ignoreMouse(false);
  applyFootDockClass(52);
  if (window.pet && typeof window.pet.setFootDock === "function") {
    try {
      const dock = await window.pet.setFootDock(true);
      applyFootDockClass(dock && dock.height);
    } catch (err) {
      console.warn("foot dock failed", err);
    }
  }
  layoutPetView();
  chatbarEl.hidden = false;
  chatInputEl.focus();
}

function closeChat() {
  if (!chatOpen && chatbarEl.hidden) return;
  chatOpen = false;
  chatKeyMode = false;
  chatbarEl.hidden = true;
  applyFootDockClass(0);
  if (window.pet && typeof window.pet.setFootDock === "function") {
    Promise.resolve(window.pet.setFootDock(false))
      .catch((err) => console.warn("foot dock close failed", err))
      .finally(() => layoutPetView());
  } else {
    layoutPetView();
  }
}

chatCloseEl.addEventListener("click", closeChat);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && (menuOpen || actionMenuOpen || outfitMenuOpen)) {
    closeMenu();
    closeActionMenu();
    closeOutfitMenu();
    return;
  }
  if (event.key === "Escape" && chatOpen) closeChat();
  if (chatOpen) return;

  if (event.key === "[") {
    event.preventDefault();
    cycleOutfit(-1);
  } else if (event.key === "]") {
    event.preventDefault();
    cycleOutfit(1);
  } else if (event.key >= "1" && event.key <= "9") {
    const i = parseInt(event.key, 10) - 1;
    if (i < OUTFITS.length) applyOutfit(i);
  } else if (event.key === "0") {
    applyOutfit(0);
  }
});

function setChatBusy(busy) {
  chatBusy = busy;
  chatSendEl.disabled = busy;
  chatInputEl.disabled = busy;
}

async function sendChat() {
  if (chatBusy) return;
  const text = chatInputEl.value.trim();
  if (!text) return;
  noteInteraction();

  if (chatKeyMode) {
    window.pet.setApiKey(text);
    closeChat();
    speak("API Key 收到喵！现在可以找塔菲聊天了。", "happy", 4000);
    return;
  }

  chatInputEl.value = "";
  chatHistory.push({ role: "user", content: text });
  if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);
  setChatBusy(true);
  setEmotion("think", 8000, 0.9);
  showBubble("塔菲正在想喵…", 8000);
  const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...chatHistory];
  const res = await window.pet.chat(messages);
  setChatBusy(false);
  if (res && res.ok) {
    const parsed = parseEmotionReply(res.content);
    chatHistory.push({ role: "assistant", content: parsed.text });
    if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);
    speak(parsed.text, parsed.emotion, 6000);
    if (parsed.action) playChatAction(parsed.action);
    chatInputEl.focus();
  } else if (res && res.error === "no-key") {
    speak("还没有 API Key 喵，把 Key 贴进来发给塔菲就能聊天了。", "sad", 5000);
    openChat("key");
  } else if (res && res.error === "bad-key") {
    speak("Key 格式好像不对喵（只能有字母数字和符号），右键菜单重新设置一下？", "shock", 5000);
    console.error("llm bad key", res.detail);
  } else if (res && res.error === "http") {
    speak(`塔菲那边连不上喵（${res.status || "?"}），检查一下 Key 对不对。`, "sad", 5000);
    console.error("llm http error", res.detail);
  } else {
    speak("网络好像出问题了喵，等会儿再试试？", "cry", 5000);
    console.error("llm error", res && res.error, res && res.detail);
  }
}

chatSendEl.addEventListener("click", sendChat);
chatInputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    sendChat();
  } else if (event.key === "Escape") {
    closeChat();
  }
});

function timeGreeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return { text: "早安喵！新的一天也要元气满满。", emotion: "happy" };
  if (h >= 11 && h < 13) return { text: "中午好喵，记得吃午饭！", emotion: "smug" };
  if (h >= 13 && h < 18) return { text: "下午好喵，来杯下午茶吧。", emotion: "smile" };
  if (h >= 18 && h < 23) return { text: "晚上好喵，今天辛苦啦！", emotion: "love" };
  return { text: "这么晚还不睡喵？快去睡觉！", emotion: "sleepy" };
}

function randomLine() {
  if (Math.random() < 0.3) return timeGreeting();
  let i = Math.floor(Math.random() * LINES.length);
  if (i === lastLine) i = (i + 1) % LINES.length;
  lastLine = i;
  return LINES[i];
}

function closeMenu(notify = true) {
  if (!menuOpen) return;
  menuEl.hidden = true;
  menuOpen = false;
  if (notify) window.pet.closeQuickMenu?.();
  if (!chatOpen && !dayRoom.drawing && !dragging && !hand.held) {
    window.pet.ignoreMouse(!hoverSolid);
  }
}

function closeActionMenu() {
  actionMenuEl.hidden = true;
  actionMenuOpen = false;
}

function closeOutfitMenu() {
  outfitMenuEl.hidden = true;
  outfitMenuOpen = false;
}

function placeMenu(el, x, y) {
  const pad = 8;
  el.style.left = `${Math.min(x, window.innerWidth - el.offsetWidth - pad)}px`;
  el.style.top = `${Math.min(y, window.innerHeight - el.offsetHeight - pad)}px`;
}

function buildOutfitMenu() {
  outfitMenuEl.innerHTML = "";
  OUTFITS.forEach((o, i) => {
    const btn = document.createElement("button");
    btn.dataset.outfit = String(i);
    const label = document.createElement("span");
    label.textContent = o.name;
    btn.appendChild(label);
    if (o.imported) {
      const x = document.createElement("span");
      x.className = "outfit-remove";
      x.textContent = "×";
      x.title = "移除这套导入服装";
      x.dataset.remove = o.id;
      btn.appendChild(x);
    }
    if (i === outfitIndex) btn.classList.add("active");
    outfitMenuEl.appendChild(btn);
  });
  const sep = document.createElement("div");
  sep.className = "outfit-sep";
  outfitMenuEl.appendChild(sep);
  const importBtn = document.createElement("button");
  importBtn.dataset.act = "import";
  importBtn.textContent = "导入官方 PMX…";
  outfitMenuEl.appendChild(importBtn);
}

function openOutfitMenu(x, y) {
  noteInteraction();
  closeActionMenu();
  buildOutfitMenu();
  outfitMenuEl.hidden = false;
  outfitMenuOpen = true;
  placeMenu(outfitMenuEl, x, y);
  window.pet.ignoreMouse(false);
}

function bindMesh(object, key) {
  const yaw = mesh ? mesh.rotation.y : 0;
  if (mesh && seatVisible) {
    applySeatPose(mesh, { weight: 0 });
    seatVisible = false;
  }
  secondaryRig?.reset();
  if (mesh && mesh !== object) scene.remove(mesh);
  mesh = object;
  mesh.position.set(0, 0, 0);
  mesh.rotation.y = yaw;
  if (!mesh.parent) scene.add(mesh);
  currentPmxKey = key;
  morphDesired = {};
  morphCurrent = {};
  if (mesh.morphTargetInfluences) mesh.morphTargetInfluences.fill(0);
  // 告诉动作曲线真实的腿长，蹲下/落地时重心才知道该降多少，脚才不会悬空
  const legBone = mesh.skeleton.getBoneByName("右足D") || mesh.skeleton.getBoneByName("右足") || mesh.skeleton.getBoneByName("右腿");
  const kneeBone = mesh.skeleton.getBoneByName("右ひざD") || mesh.skeleton.getBoneByName("右ひざ") || mesh.skeleton.getBoneByName("右膝");
  const ankleBone = mesh.skeleton.getBoneByName("右足首D") || mesh.skeleton.getBoneByName("右足首") || mesh.skeleton.getBoneByName("右脚踝");
  if (legBone && kneeBone && ankleBone) {
    // 子骨骼的 position 是相对父骨骼的偏移，长度即该段骨长
    setLegRig(kneeBone.position.length(), ankleBone.position.length());
  }
  morphIndex = { ...mesh.morphTargetDictionary };
  fitCamera();
  // 头发这种"挂件"用弹簧跟随，不跟身体硬转（换模型/换衣服时要重建）
  secondaryRig = createSecondaryRig(THREE, mesh);
  // 骨架自检：缺骨时对应通道会**静默失效**（不报错，只是不动），所以这里必须喊出来
  rigReport = checkRig(mesh.skeleton.bones.map((b) => b.name));
  if (rigReport.warnings.length) {
    console.info("taffy: 骨架次要骨不全（效果打折，不影响可用） ——\n  " + rigReport.warnings.join("\n  "));
  }
  if (!rigReport.ok) {
    console.warn("taffy: 骨架不全，以下功能会失效 ——\n  " + rigReport.problems.join("\n  "));
  }
}

// 只有最后一次选择能更改场景、列表和持久化设置。
async function applyOutfit(index, announce = true) {
  if (!wardrobe) return false;
  if (announce) noteInteraction();
  const o = OUTFITS[((index % OUTFITS.length) + OUTFITS.length) % OUTFITS.length];
  const token = ++outfitToken;
  pendingOutfit = o;
  const timer = announce ? window.setTimeout(() => {
    if (token === outfitToken) speak("换衣服中喵…", "blush", 1600);
  }, 400) : 0;
  try {
    if (!await wardrobe.wear(o) || token !== outfitToken) return false;
    outfitIndex = OUTFITS.indexOf(o);
    try { localStorage.setItem("taffy-outfit", o.id); } catch {}
    if (outfitMenuOpen) buildOutfitMenu();
    if (announce) {
      const change = respond("outfit", { outfit: o.id });
      speak(change.line || o.line, o.emotion || "happy", 2800);
    }
    return true;
  } catch (err) {
    console.error("outfit load failed", o.id, err);
    if (announce && token === outfitToken) speak("衣服或贴图没加载好，先穿原来这套喵。", "sad");
    return false;
  } finally {
    window.clearTimeout(timer);
    if (token === outfitToken) pendingOutfit = null;
  }
}

async function restoreOutfit() {
  const token = outfitToken;
  await refreshExtraOutfits();
  if (token !== outfitToken) return;
  let saved;
  try { saved = localStorage.getItem("taffy-outfit"); } catch {}
  const index = OUTFITS.findIndex(o => o.id === saved);
  if (index > 0) await applyOutfit(index, false);
}

async function applyOutfitById(id) {
  let index = OUTFITS.findIndex(o => o.id === id);
  if (index < 0) {
    // 可能刚在预览窗口导入，桌宠启动时还没有这一套。
    const token = ++outfitToken;
    wardrobe?.cancel();
    pendingOutfit = null;
    await refreshExtraOutfits();
    if (token !== outfitToken) return;
    index = OUTFITS.findIndex(o => o.id === id);
  }
  if (index >= 0) await applyOutfit(index);
  else speak("没找到这套衣服喵。", "sad");
}

function mergeExtraOutfits(extras) {
  if (!Array.isArray(extras) || !extras.length) return;
  const seen = new Set(OUTFITS.map((o) => o.id));
  for (const extra of extras) {
    if (!extra || !extra.id || !extra.pmxUrl || seen.has(extra.id)) continue;
    seen.add(extra.id);
    OUTFITS.push({
      id: extra.id,
      name: extra.name || extra.id,
      pmxUrl: extra.pmxUrl,
      imported: Boolean(extra.imported),
      emotion: extra.emotion || "happy",
      line: extra.line || "换好新衣服了喵！",
    });
  }
}

async function refreshExtraOutfits() {
  if (!window.pet || typeof window.pet.listOutfits !== "function") return;
  try {
    mergeExtraOutfits(await window.pet.listOutfits());
  } catch (err) {
    console.error("list outfits failed", err);
  }
}

async function importOfficialOutfit() {
  if (!window.pet || typeof window.pet.importOutfit !== "function") {
    speak("这版桌宠还不能导入衣服喵。", "sad");
    return;
  }
  speak("选一个带 pmx 的官方模型文件夹喵。", "smile", 2400);
  try {
    const result = await window.pet.importOutfit();
    if (!result || result.error === "cancel") return;
    if (!result.ok || !result.outfit) {
      const msg =
        result && result.error === "no-pmx"
          ? "这个文件夹里没有 pmx 喵。"
          : "导入失败了喵。";
      speak(msg, "sad");
      return;
    }
    mergeExtraOutfits([result.outfit]);
    const i = OUTFITS.findIndex((o) => o.id === result.outfit.id);
    if (i >= 0) await applyOutfit(i);
    else speak("衣服已经放进来了喵。", "happy");
  } catch (err) {
    console.error("import outfit failed", err);
    speak("导入失败了喵。", "sad");
  }
}

async function removeImportedOutfit(id) {
  if (!window.pet || typeof window.pet.removeOutfit !== "function") return;
  try {
    const result = await window.pet.removeOutfit(id);
    if (!result || !result.ok) {
      speak("这套衣服移不走喵。", "sad");
      return;
    }
    const cur = OUTFITS[outfitIndex];
    const gone = OUTFITS.find((o) => o.id === id);
    if (pendingOutfit === gone) {
      wardrobe?.cancel();
      outfitToken++;
      pendingOutfit = null;
    }
    if (gone?.pmxUrl) wardrobe?.forget(gone.pmxUrl);
    OUTFITS = OUTFITS.filter((o) => o.id !== id);
    if (cur && cur.id === id) await applyOutfit(0);
    else {
      outfitIndex = Math.max(0, OUTFITS.indexOf(cur));
      if (outfitMenuOpen) buildOutfitMenu();
    }
    speak("这套导入的衣服拿走了喵。", "smile");
  } catch (err) {
    console.error("remove outfit failed", err);
    speak("这套衣服移不走喵。", "sad");
  }
}

function cycleOutfit(dir) {
  applyOutfit((pendingOutfit ? OUTFITS.indexOf(pendingOutfit) : outfitIndex) + dir);
}

// 主动来访与散步共用走路骨骼。只响应真实操作才刷新困意计时。
const wishEl = document.getElementById("wish");
const fulfill = document.getElementById("fulfill");
announceWish(null);
let wishTimer;
const dayRoom = createDayRoom({
  onFocusChange() { if (menuOpen) refreshSnacks(); },
  scene, camera, renderer,
  ready(kind) {
    if (!mesh || !loaderEl.hidden || document.hidden) return false;
    if (kind === "label") return bubbleEl.hidden && wishEl.hidden && !menuOpen && !chatOpen;
    if (dragging || chatOpen || chatBusy || hand.held || pendingOutfit || menuOpen || actionMenuOpen || outfitMenuOpen) return false;
    if (kind === "user") return true;
    if (visits.current || hand.active || gesture.name || bodyAct.name || spin.playing || stomp.playing ||
        walker.active || idleAct.name || !bubbleEl.hidden) return false;
    if (kind === "wave") return !seat.weight && sleep.stage === "awake";
    return !hoverSolid && !seat.active;
  },
  prepare(kind) {
    if (kind === "focus") {
      if (visits.current) {
        const now = performance.now();
        visits.cancel(now);
        visits.arm(now);
      }
      if (walker.active && !walker.manual) stopWalking();
      return;
    }
    noteInteraction();
    stopAllActions();
    bubbleEl.hidden = true;
    talkingUntil = 0;
    hoverSolid = false;
    pendingIgnoreReady = false;
    window.pet.ignoreMouse(false);
  },
  play(action, line) {
    if (runAction(action)) {
      showBubble(line, 2700);
      if (action === "doubleHeart" || action === "twinkle") {
        const p = touchPoints()?.body;
        if (p) pop(document.body, p.x, p.y, "trick");
      }
    }
  },
  shotPose(action) {
    if (!runAction(action)) return null;
    showBubble("看镜头，三、二、一～", 1550);
    return gesture.start + gesture.duration * (actionById(action)?.phase ?? .5);
  },
  message: line => showBubble(line, 2400),
  onExit() {
    hoverSolid = false;
    pendingIgnoreReady = false;
    if (!menuOpen && !chatOpen) window.pet.ignoreMouse(true);
  },
});

const visits = createVisits({
  read: readSave,
  plan: (move, preview) => window.pet.visitPlan(move, preview),
  blocked(manual) {
    if (dayRoom.busy || (!manual && dayRoom.quiet) ||
        seat.active || hand.active || (!manual && (seat.weight || hand.weight)) ||
        document.hidden || !loaderEl.hidden || !mesh || pendingOutfit || dragging || menuOpen ||
        chatBusy || chatOpen || actionMenuOpen || outfitMenuOpen || walker.active ||
        gesture.name || bodyAct.name || spin.playing || stomp.playing) return true;
    return !manual && (hoverSolid || idleAct.name || sleep.stage !== "awake" || sleep.blend > .01 ||
      !bubbleEl.hidden || performance.now() < emotion.until || walker.blend > .01);
  },
  move(direction, now) {
    walker.generation++;
    Object.assign(walker, { active:true, manual:false, brisk:true, direction,
      startedAt:now, stopAt:Infinity, nextAutoAt:Infinity, lastStepAt:now,
      stepError:0, stepPending:false, distToEdge:Infinity });
  },
  stop: () => stopWalking(),
  prompt(wish, now) {
    if (settingsReady && companion.memories && readMemories().favoriteWish === wish.type && Math.random() < .4) {
      wish.line = { head:"还像上次那样，轻轻揉揉头好不好？", hug:"又想要你那个暖乎乎的抱抱了～",
        feed:"还记得我们常吃的小鱼干吗？" }[wish.type];
    }
    announceWish(wish);
    const spec = actionById(wish.pose);
    if (startGesture(spec.gesture)) {
      if (wish.type === "hug") {
        gesture.inviting = true;
        // 由来访计时器收起邀请，留出一段余量供超时那一帧采样淡出。
        gesture.duration = wish.wait + 500;
      }
      setEmotion(spec.emotion, gesture.duration, .9, false);
    }
    talkingUntil = now + 1850;
    wishEl.dataset.kind = wish.type;
    document.getElementById("wishLine").textContent = wish.line;
    fulfill.querySelector("use").setAttribute("href", "./play-art.svg#" + (wish.type === "hug" ? "heart" : "paw"));
    fulfill.querySelector("span").textContent = { head:"摸摸头", feed:"喂一条", hug:"抱抱" }[wish.type];
    fulfill.title = wish.type === "feed" ? `还剩 ${readSave().snacks} 条小鱼干`
      : wish.type === "hug" ? "也可以直接点小菲，抱住她" : "也可以直接点小菲的头，或左右轻抚";
    wishEl.hidden = false;
    wishTimer = document.getElementById("wishTime").animate(
      [{ transform:"scaleX(1)" }, { transform:"scaleX(0)" }], { duration:wish.wait, fill:"forwards" });
    restartHoverHold(now);
  },
  hide() {
    announceWish(null);
    wishEl.hidden = true;
    wishTimer?.cancel();
    if (gesture.inviting || gesture.name === "askPat" || gesture.name === "askFish") {
      clearDiscreteActions();
      emotion.until = 0;
      talkingUntil = 0;
    }
    restartHoverHold();
  },
});
fulfill.addEventListener("click", () => {
  const wish = visits.asking();
  if (wish) desktopCare(wish.type);
});
document.getElementById("later").addEventListener("click", () => visits.finish(performance.now(), false));
function tryVisit(type) {
  if (!visits.enabled || !mesh || dragging || chatOpen || chatBusy || pendingOutfit) return;
  const now = performance.now();
  noteInteraction(now);
  visits.cancel(now);
  stopAllActions();
  closeMenu();
  closeActionMenu();
  closeOutfitMenu();
  bubbleEl.hidden = true;
  lastInteract = now;
  if (type === "feed" && !readSave().snacks) {
    showBubble("小鱼干吃光啦，去游乐屋玩一局吧！", 2600);
    visits.arm(now);
    return;
  }
  visits.begin(type);
}
document.addEventListener("visibilitychange", () => {
  const now = performance.now();
  if (document.hidden) {
    dayRoom.cancel();
    releaseHand();
    standUp();
    visits.cancel(now);
  }
  else visits.arm(now);
});

const feedButton = menuEl.querySelector('[data-act="feed"]');
function quickState(scale = menuScale()) {
  const focus = dayRoom.snapshot().focus;
  return { snacks:readSave().snacks, scale, canShrink:scale > .5, canGrow:scale < 1.7,
    magicDraw:companion.magicDraw, petCamera:companion.petCamera, focusTimer:companion.focusTimer,
    focus:focus.active ? (focus.paused ? "paused" : "running") : "idle" };
}

function refreshSnacks(scale) {
  feedButton.textContent = `喂小鱼干 ×${readSave().snacks}`;
  if (menuOpen) window.pet.updateQuickMenu?.(quickState(scale));
}
window.addEventListener("storage", e => {
  if (e.key !== SAVE_KEY) return;
  if (menuOpen) refreshSnacks();
  const now = performance.now();
  const game = gameEvent(e.oldValue, e.newValue);
  if (game) {
    const feedback = respond("game", game);
    if (feedback.line && mesh && !visits.current && !companionsBusy() && !sleepBlockedByAction(now) && sleep.stage === "awake") {
      showBubble(feedback.line, 2600);
    }
  } else if (e.newValue) {
    const before = parseSave(e.oldValue), after = parseSave(e.newValue);
    if (after.feeds > before.feeds) respond("feed");
    else if (after.pats > before.pats) respond("head");
  }
  // 游乐屋的互动也能回应，桌面端不再二次扣鱼、加分。
  const wish = visits.asking();
  if (wish && e.newValue) {
    const before = parseSave(e.oldValue), after = parseSave(e.newValue);
    if ((wish.type === "head" && after.pats > before.pats) ||
        (wish.type === "feed" && after.feeds > before.feeds)) {
      visits.finish(now, true);
      runAction("careJoy", true);
      return;
    }
  }
  visits.arm(now);
});

function openMenu(x, y) {
  walkWasActiveOnMenuOpen = walker.active;
  refreshSnacks();
  // 允许从右键菜单定格已坐下的小菲。
  if (!seat.active) noteInteraction(performance.now(), !!visits.asking());
  closeActionMenu();
  menuOpen = true;
  if (window.pet.openQuickMenu) {
    window.pet.openQuickMenu(x, y, quickState());
    return;
  }
  // 独立渲染预览没有主进程弹窗，仍支持原地操作。
  menuEl.hidden = false;
  placeContextMenu(x, y);
  window.pet.ignoreMouse(false);
}

// 动作菜单由 ACTIONS 生成，菜单、托盘、动作预览的名字不会各说各话
function buildActionMenu() {
  actionMenuEl.innerHTML = "";
  for (const spec of ACTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.motion = spec.id;
    btn.textContent = spec.name;
    actionMenuEl.appendChild(btn);
  }
}
buildActionMenu();

menuEl.addEventListener("click", event => {
  const btn = event.target.closest("button");
  if (btn) dispatchMenu(btn.dataset.act);
});

function dispatchMenu(act) {
  closeMenu(false);
  // 原地预览菜单没有独立窗口，缩放仍通过设置生效。
  if (act === "bigger" || act === "smaller") {
    window.pet.setSettings({scale:menuScale() + (act === "bigger" ? .1 : -.1)})
      .catch(() => showBubble("调整大小失败，请再试一次。", 1800));
  }
  if (act === "scale-error") showBubble("调整大小失败，请再试一次。", 1800);
  if (act === "settings") window.pet.openSettings();
  if (act === "actions" || act === "outfits") window.pet.openStudio(act);
  if (act === "chat") openChat("chat");
  if (act === "play") window.pet.openStudio("play");
  if (act === "companion") window.pet.openSettings("companion");
  if (act === "day") window.pet.openSettings("day");
  if (act?.startsWith("day-")) dayRoom.command(act);
  if (act === "feed") desktopCare("feed");
  if (act === "quit") window.pet.quit();
}

actionMenuEl.addEventListener("click", (event) => {
  const btn = event.target.closest("button");
  if (!btn) return;
  const motion = btn.dataset.motion;
  const wasWalking = walkWasActiveOnMenuOpen;
  walkWasActiveOnMenuOpen = false;
  closeActionMenu();
  restartHoverHold();

  // 走路按钮是开关：正在走就停下，不走才起步
  if (motion === "walk" && wasWalking) {
    stopWalking();
    showBubble("塔菲停下来啦喵。", 1800);
    return;
  }
  runAction(motion);
});

outfitMenuEl.addEventListener("click", (event) => {
  const removeEl = event.target.closest("[data-remove]");
  if (removeEl) {
    event.preventDefault();
    event.stopPropagation();
    closeOutfitMenu();
    removeImportedOutfit(removeEl.dataset.remove);
    return;
  }
  const btn = event.target.closest("button");
  if (!btn) return;
  if (btn.dataset.act === "import") {
    closeOutfitMenu();
    importOfficialOutfit();
    return;
  }
  const i = parseInt(btn.dataset.outfit, 10);
  closeOutfitMenu();
  if (Number.isFinite(i)) applyOutfit(i);
});

// ---------- 自动更新事件 ----------
function showUpdateBubble(text, ms = 6000) {
  showBubble(text, ms);
}
const updateChannels = [
  ["update-available", (v) => showUpdateBubble("发现新版本 v" + v + "，正在下载喵…", 6000)],
  ["update-progress", (p) => {
    if (p % 20 < 5 || p >= 100) showUpdateBubble("正在下载更新 " + p + "% 喵…", 2000);
  }],
  ["update-downloaded", (v) => showUpdateBubble("新版本 v" + v + " 已下载喵！\n托盘图标右键选'安装更新'重启生效，\n或者下次退出时自动安装。", 8000)],
  ["update-none", () => showUpdateBubble("已经是最新版喵。", 4000)],
  [
    "update-error",
    (message) => {
      // 把真实原因露出来（太长就截断），否则只看到"失败了"没法排查
      const detail = String(message || "").replace(/\s+/g, " ").trim();
      const hint = detail ? "：" + detail.slice(0, 80) : "喵，稍后再试？";
      showUpdateBubble("检查更新失败" + hint, 7000);
    },
  ],
  ["update-not-ready", () => showUpdateBubble("更新还没下载好喵，等进度跑完再点～", 4500)],
];
for (const [ch, fn] of updateChannels) {
  window.pet.onUpdate(ch, fn);
}

// ---------- 托盘菜单命令 ----------
if (window.pet && typeof window.pet.onSettings === "function") {
  window.pet.onSettings((settings) => {
    if (!settings) return;
    applyAppearance(settings);
    if (typeof settings.walkMode !== "boolean") return;
    if (settings.walkMode === walkModeEnabled) return;
    setWalkMode(settings.walkMode, true, false);
  });
}

if (window.pet && typeof window.pet.getSettings === "function") {
  window.pet.getSettings().then((settings) => {
    if (!settings) return;
    applyAppearance(settings);
    if (settings.walkModeSaved) {
      setWalkMode(Boolean(settings.walkMode), false, false);
    } else if (walkModeEnabled) {
      window.pet.setSettings({ walkMode: true }).catch(() => {});
    }
  }).catch(() => {});
}

// Ctrl+滚轮 = 无级缩放，Shift+滚轮 = 不透明度。两者都在主进程落盘。
window.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey && !event.shiftKey) return;
    if (!window.pet || typeof window.pet.setSettings !== "function") return;
    event.preventDefault();
    const dir = event.deltaY > 0 ? -1 : 1;
    if (event.ctrlKey) {
      const next = Math.min(1.7, Math.max(0.5, Math.round((appearance.scale + dir * 0.07) * 100) / 100));
      if (next === appearance.scale) return;
      appearance.scale = next;
      window.pet.setSettings({ scale: next }).catch(() => {});
      showBubble("大小 " + Math.round(next * 100) + "%", 900);
    } else {
      const next = Math.min(1, Math.max(0.25, Math.round((appearance.opacity + dir * 0.07) * 100) / 100));
      if (next === appearance.opacity) return;
      appearance.opacity = next;
      if (stage) stage.style.opacity = String(next);
      window.pet.setSettings({ opacity: next }).catch(() => {});
      showBubble("不透明度 " + Math.round(next * 100) + "%", 900);
    }
  },
  { passive: false }
);

window.pet.onTrayCommand((msg) => {
  const cmd = typeof msg === "string" ? msg : msg && msg.cmd;
  if (cmd === "quick-select") {
    if (menuOpen) dispatchMenu(msg.id);
  }
  else if (cmd?.startsWith?.("day-")) dayRoom.command(cmd);
  else if (cmd === "seat-toggle" || cmd === "hand-invite" || cmd?.startsWith?.("memory-play:")) previewCompanion(cmd);
  else if (cmd === "ask-hug") tryVisit("hug");
  else if (cmd === "ask-pat" || cmd === "ask-fish") tryVisit(cmd === "ask-pat" ? "head" : "feed");
  else if (cmd === "set-api-key") openChat("key");
  else if (cmd === "credit") speak(CREDIT, "glasses", 5200);
  else if (cmd === "actions") {
    noteInteraction();
    closeMenu();
    closeOutfitMenu();
    actionMenuEl.hidden = false;
    actionMenuOpen = true;
    placeMenu(actionMenuEl, 16, 48);
    window.pet.ignoreMouse(false);
  }
  else if (cmd === "outfits") openOutfitMenu(16, 48);
  else if (cmd === "apply-outfit") {
    applyOutfitById(msg.id);
  }
  else if (cmd === "play-action") runAction(msg && msg.motion);
  else if (cmd === "walk-mode") setWalkMode(!walkModeEnabled);
  else if (cmd === "top") speak(msg.on ? "会一直站在最上面喵。" : "先不置顶了喵。", msg.on ? "smug" : "sad");
  else if (cmd === "open-settings") {
    if (window.pet && typeof window.pet.openSettings === "function") window.pet.openSettings();
  }
  else if (cmd === "gaze") {
    // 主进程轮询全局光标送来的方向（右正 / 上正），没在悬停时用它当视线目标
    gaze.nx = Number(msg.nx) || 0;
    gaze.ny = Number(msg.ny) || 0;
  }
  else if (cmd === "agent") handleAgentStatus(msg && msg.state, msg && msg.text);
  else if (cmd === "no-feed") showBubble("更新源还没配置喵，等塔菲作者发布新版本就行。", 5000);
  else if (cmd === "no-download") showBubble("没有已下载的更新喵。", 4000);
});

const maskPixel = new Uint8Array(4);
let alphaCacheCell = "";
let alphaCacheAt = 0;
let alphaCacheValue = 0;

// 读 mask 缓冲的 1 像素判断光标是否落在小菲身上。
// 只读 256² 的小图，避免每次 pointermove 都去回读整块 drawingBuffer（会阻塞 GPU 管线）。
function readAlpha(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return 0;
  if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return 0;

  // 同一个 4px 格子里反复移动不重复回读
  const cell = ((clientX - rect.left) / 4 | 0) + ":" + ((clientY - rect.top) / 4 | 0);
  const now = performance.now();
  if (cell === alphaCacheCell && now - alphaCacheAt < 60) return alphaCacheValue;

  const u = (clientX - rect.left) / rect.width;
  const v = (clientY - rect.top) / rect.height;
  const x = Math.min(MASK_SIZE - 1, Math.max(0, Math.floor(u * MASK_SIZE)));
  const y = Math.min(MASK_SIZE - 1, Math.max(0, Math.floor((1 - v) * MASK_SIZE)));
  try {
    renderer.readRenderTargetPixels(maskTarget, x, y, 1, 1, maskPixel);
  } catch (err) {
    return 0;
  }
  alphaCacheCell = cell;
  alphaCacheAt = now;
  alphaCacheValue = maskPixel[3];
  return alphaCacheValue;
}

function companionsBusy() {
  return dayRoom.busy || hand.active || hand.weight > 0 || seat.active || seat.weight > 0;
}

function touchPoints() {
  return projectTouchZones(mesh, camera, renderer.domElement.getBoundingClientRect());
}

function standUp(rearm = false) {
  if (seat.active) window.pet.seatDock?.(false);
  seat.stop(rearm);
}

function sitDown(manual) {
  if (manual) seat.start(performance.now(), true);
  window.pet.seatDock?.(true);
  const feedback = manual ? respond("seat") : null;
  setEmotion("smile", 2200, .68, false);
  if (manual) showBubble(feedback.line || "坐在这里，陪你歇一会儿～", 2400);
}

function offerHand(side, now, anchor) {
  handCandidate = null;
  hand.offer(side, now, anchor);
  document.body.dataset.hand = "offer";
  showBubble("按住小手，左右牵着我走吧～", 2900);
  setEmotion("smile", 2600, .73, false);
}

function releaseHand() {
  handCandidate = null;
  if (!hand.active) return;
  const pointerId = hand.pointerId;
  const held = hand.held;
  hand.release();
  offerAfter = performance.now() + 1800;
  if (held) {
    if (document.body.hasPointerCapture(pointerId)) document.body.releasePointerCapture(pointerId);
    stopWalking();
    walker.fading = true;
    pressPoint = null;
    hoverSolid = false;
    pendingIgnoreX = hand.x;
    pendingIgnoreY = hand.y;
    pendingButtons = 0;
    pendingIgnoreReady = true;
  }
  delete document.body.dataset.hand;
  handHint.hidden = true;
  restartHoverHold();
}

function previewCompanion(cmd) {
  if (!mesh || !loaderEl.hidden || dragging || hand.held || chatOpen || chatBusy || pendingOutfit) return;
  const sitting = seat.active;
  if (cmd === "seat-toggle" && !companion.autoSeat || cmd === "hand-invite" && !companion.handHold) return;
  let entry;
  if (cmd.startsWith("memory-play:")) {
    if (!companion.memories) return;
    entry = readMemories().entries.find(item => item.id === cmd.slice("memory-play:".length));
    if (!entry) return;
  }
  noteInteraction();
  stopAllActions();
  closeMenu();
  closeActionMenu();
  closeOutfitMenu();
  if (cmd === "seat-toggle") {
    if (!sitting) sitDown(true);
  } else if (cmd === "hand-invite") {
    offerHand("R", performance.now(), null);
  } else if (entry?.id === "seat" && companion.autoSeat) {
    seat.start(performance.now(), true);
    window.pet.seatDock?.(true);
    replaying = true;
    showBubble(entry.line, 3000);
  } else if (entry && runAction(entry.action)) {
    replaying = true;
    showBubble(entry.line, 3200);
  }
}

function canOfferHand() {
  return companion.handHold && !dayRoom.busy && !visits.current && !gesture.name && !bodyAct.name &&
    !dragging && !spin.playing && !stomp.playing && !walker.active && !idleAct.name &&
    !menuOpen && !actionMenuOpen && !outfitMenuOpen && !chatOpen && !chatBusy && !pendingOutfit &&
    !seat.active && !seat.weight && !hand.weight && !hand.active && sleep.blend < .05;
}

function offeredAt(x, y, palm) {
  if (!hand.offered) return false;
  return [palm, hand.anchor].some(p => p && Math.hypot(p.x - x, p.y - y) <= p.r * 1.38);
}

function tickCompanion(now, dt) {
  if (now >= lastDayCheck) {
    const greeting = recordDay();
    if (greeting && bubbleEl.hidden && !visits.current && !companionsBusy() && !sleepBlockedByAction(now) &&
        sleep.stage === "awake") showBubble(greeting, 2800);
    lastDayCheck = now + 30000;
  }
  if (handCandidate) {
    if (!canOfferHand() || !hoverSolid) handCandidate = null;
    else if (now - handCandidate.start >= HAND_DELAY[companion.handDelay]) {
      offerHand(handCandidate.side, now, handCandidate.anchor);
    }
  }
  if (hand.offered && now >= hand.until) {
    releaseHand();
    if (hoverSolid) pendingIgnoreReady = true;
  }
  if (hand.active || hand.weight) {
    const palm = touchPoints()?.["hand" + hand.side];
    hand.tick(dt, palm, window.innerHeight);
    if (hand.held) followPalm(now, palm);
    if (!hand.active && !hand.weight && hoverSolid) pendingIgnoreReady = true;
  }
  const idleMs = sleep.forceIdleMs ?? now - lastInteract;
  // 情绪或待机动作刚结束时，有时来访与落座会同时到点。先给来访留出起步机会。
  const visitDue = visits.enabled && !dayRoom.quiet && now + 1800 >= visits.due && idleMs >= 16000;
  const busy = visitDue || dayRoom.busy || !settingsReady || sleepBlockedByAction(now) || visits.current || hand.active ||
    hand.weight || idleAct.name || pendingOutfit || chatBusy || sleep.blend > .01 ||
    !loaderEl.hidden || !bubbleEl.hidden || walker.blend > .02 || actionFade.active;
  if (seat.tick(now, dt, companion, idleMs, busy)) {
    if (seat.active) sitDown(false);
    else window.pet.seatDock?.(false);
  }
}

function followPalm(now, palm) {
  const target = dragMoved && palm && followTarget(hand.x - palm.x, window.innerHeight, hand.edge);
  if (!target) {
    if (walker.active) stopWalking(false);
    return;
  }
  if (!walker.active) {
    walker.generation++;
    Object.assign(walker, { active:true, manual:true, brisk:false, startedAt:now, stopAt:Infinity,
      stepError:0, lastStepAt:now - 34, stepPending:false, distToEdge:Infinity });
  }
  walker.direction = target.direction;
  hand.remaining = target.remaining;
}

function finishHold(e) {
  if (!hand.held || e.pointerId !== hand.pointerId) return;
  const tap = !dragMoved && !movedFromPress(e) && performance.now() - hand.since < 325;
  const side = hand.side;
  releaseHand();
  if (tap) {
    if (companion.touchZones) zoneTouch("hand" + side);
    else onTap();
    return;
  }
  noteInteraction();
  const feedback = respond("hold");
  const change = interact("body");
  const line = change.unlock ? "解锁「" + change.unlock.trick + "」啦！" : feedback.line || "下次也要牵着我哦～";
  showBubble(line, 2400);
  setEmotion(feedback.emotion || "blush", 2100, .79, false);
}

function zoneTouch(zone) {
  const type = zone.startsWith("hand") ? (gesture.name === "highFive" ? "highFive" : "hand")
    : zone.startsWith("cheek") ? "cheek" : zone;
  lastTouch = type;
  if (type === "head") return desktopCare("head");
  const [action, fallback] = {
    hair: ["hairTuck", "帮我顺顺头发呀～"],
    cheek: ["touch", "脸颊被你戳红啦～"],
    nose: ["tilt", "哎呀，鼻子痒痒的！"],
    hand: ["highFive", "再碰一下举起的手，击个掌吧！"],
    highFive: ["cheer", "啪！击掌成功～"],
  }[type];
  const feedback = respond(type);
  if (type === "hair") {
    noteInteraction();
    stopAllActions();
    startIdleMotion(action);
  } else runAction(action);
  const change = type === "hand" ? {} : interact("body");
  if (type === "highFive") playSound("chirp", .56);
  if (type === "nose") blinkUntil = performance.now() + 150;
  const point = touchPoints()?.[zone];
  if (point) pop(document.body, point.x, point.y, "head");
  if (type !== "hair") setEmotion(feedback.emotion || actionById(action).emotion, 2000, .85, false);
  const line = type === "hand" ? fallback : feedback.line || fallback;
  showBubble(change.unlock ? line + " 解锁「" + change.unlock.trick + "」！" : line, 2300);
}

function updateIgnore(clientX, clientY) {
  if (dayRoom.drawing) return;
  if (menuOpen || actionMenuOpen || outfitMenuOpen || dragging || chatOpen) {
    window.pet.ignoreMouse(false);
    return;
  }
  // 加载卡片由系统直接处理拖动，不能反复切换鼠标穿透打断原生移动。
  if (!loaderEl.hidden) {
    hoverSolid = false;
    hoverSince = 0;
    return;
  }
  const overUi = (!bubbleEl.hidden && bubbleEl.contains(document.elementFromPoint(clientX, clientY))) ||
    (!wishEl.hidden && wishEl.contains(document.elementFromPoint(clientX, clientY)));
  const alpha = readAlpha(clientX, clientY);
  const wasHover = hoverSolid;
  const points = !overUi && (hand.offered || (alpha > 12 && canOfferHand())) ? touchPoints() : null;
  hoverSolid = alpha > 12 || offeredAt(clientX, clientY, points?.["hand" + hand.side]);
  const zone = points && !hand.offered && hitTouchZone(points, clientX, clientY, TOUCH_SCALE[companion.touchScale]);
  if (!zone || !zone.startsWith("hand") || pendingButtons || performance.now() < offerAfter) handCandidate = null;
  else if (handCandidate?.side !== zone.at(-1)) {
    handCandidate = { side: zone.at(-1), start: performance.now(), anchor: points[zone] };
  }
  if (hoverSolid && !wasHover) hoverSince = performance.now();
  if (!hoverSolid) hoverSince = 0;
  window.pet.ignoreMouse(!(hoverSolid || overUi));
}

window.addEventListener("pointermove", (event) => {
  if (dayRoom.drawing) return;
  dayRoom.motion(event);
  const canvas = renderer.domElement.getBoundingClientRect();
  const cw = Math.max(1, canvas.width);
  const ch = Math.max(1, canvas.height);
  lastPointer.nx = ((event.clientX - canvas.left) / cw) * 2 - 1;
  lastPointer.ny = 1 - ((event.clientY - canvas.top) / ch) * 2;
  lastPointer.inside = true;
  if (hand.held) {
    if (event.pointerId !== hand.pointerId) return;
    if (!(event.buttons & 1)) return finishHold(event);
    dragMoved ||= movedFromPress(event);
    hand.x = event.clientX;
    hand.y = event.clientY;
    return;
  }
  if (dragging && lastScreen) {
    const dx = event.screenX - lastScreen.x;
    const dy = event.screenY - lastScreen.y;
    if (Math.abs(dx) + Math.abs(dy) > 2 || movedFromPress(event)) {
      if (!dragMoved && (visits.current || seat.active)) noteInteraction();
      if (!dragMoved && gesture.reply) clearDiscreteActions();
      dragMoved = true;
    }
    window.pet.moveBy(dx, dy);
    lastScreen = { x: event.screenX, y: event.screenY };
    return;
  }
  // 命中检测要走 GPU 回读，很贵；pointermove 一秒能来上百次。
  // 这里只记住最新位置，交给下一帧统一判定（每帧最多一次）
  pendingIgnoreX = event.clientX;
  pendingIgnoreY = event.clientY;
  pendingButtons = event.buttons;
  pendingIgnoreReady = true;
});

let pendingIgnoreX = 0;
let pendingIgnoreY = 0;
let pendingIgnoreReady = false;
let pendingButtons = 0;
const stroke = createStrokeTracker();
document.documentElement.addEventListener("pointerleave", () => {
  if (dragging || hand.held) return;
  handCandidate = null;
  hoverSolid = false;
  hoverSince = 0;
  pendingIgnoreReady = false;
  stroke(null, performance.now());
});
const headCenter = new THREE.Vector3();
const hairTop = new THREE.Vector3();
function headRegion() {
  // 和相机一起缩放，兼容不同的桌宠窗口和底部停靠留白。
  const { left, top, width, height } = renderer.domElement.getBoundingClientRect();
  mesh.localToWorld(headCenter.set(0, 13.6, 0)).project(camera);
  mesh.localToWorld(hairTop.set(0, 17, 0)).project(camera);
  return {
    x: left + width * (1 + headCenter.x) / 2,
    y: top + height * (1 - headCenter.y) / 2,
    r: Math.max(1, height * Math.abs(hairTop.y - headCenter.y) / 2),
  };
}
function desktopCare(type) {
  if (!mesh || !loaderEl.hidden) return;
  const wish = visits.asking();
  const requested = wish?.type === type;
  if (type === "hug") {
    if (requested) acceptHug(performance.now());
    return;
  }
  const change = interact(type, { requested });
  if (change.reason) {
    if (wish) {
      const line = document.getElementById("wishLine");
      line.textContent = change.reason;
      setTimeout(() => { if (visits.asking() === wish) line.textContent = wish.line; }, 1400);
    }
    else showBubble(change.reason, 1800);
    return;
  }
  const feedback = respond(type, { requested });
  const [action, original] = requested ? thanks(wish) : reaction(type);
  const line = feedback.line || original;
  if (requested) visits.finish(performance.now(), true);
  runAction(!requested && feedback.action || action, requested);
  if (requested) playSound(type === "head" ? "purr" : "chirp", .6);
  const { x, y, r } = headRegion();
  pop(document.body, x, y + (type === "feed" ? r * .48 : 0), type);
  const message = change.unlock ? `${line} 解锁「${change.unlock.trick}」！` : line;
  showBubble(`${message} 亲密度 +${change.bond}`, 2900);
}
function flushPendingIgnore() {
  if (!pendingIgnoreReady) return;
  pendingIgnoreReady = false;
  updateIgnore(pendingIgnoreX, pendingIgnoreY);
  const now = performance.now();
  if (!mesh || hand.active || !hoverSolid || pendingButtons || dragging || menuOpen || actionMenuOpen ||
      outfitMenuOpen || chatOpen || chatBusy || sleep.blend > .05 ||
      gesture.inviting || (!visits.asking() && Object.values(actionState(now)).some(Boolean))) {
    stroke(null, now);
    return;
  }
  const { x, y, r } = headRegion();
  const dx = (pendingIgnoreX - x) / r, dy = (pendingIgnoreY - y) / r;
  if (stroke(dx * dx + dy * dy < 1.12 ? dx : null, now)) desktopCare("head");
}

window.addEventListener("pointerdown", (event) => {
  if (dayRoom.drawing || wishEl.contains(event.target) || hand.held) return;
  if (event.button !== 0) return;
  if (menuOpen && !menuEl.contains(event.target)) {
    closeMenu();
    return;
  }
  if (actionMenuOpen && !actionMenuEl.contains(event.target)) closeActionMenu();
  if (outfitMenuOpen && !outfitMenuEl.contains(event.target)) closeOutfitMenu();
  // 聊天输入框打开时，点击输入框以外的区域（宠物/空白）直接关闭
  if (chatOpen) {
    if (!chatbarEl.contains(event.target)) closeChat();
    return;
  }
  const onMenu = menuEl.contains(event.target) || actionMenuEl.contains(event.target) || outfitMenuEl.contains(event.target);
  if (onMenu) return;
  if (!loaderEl.hidden) return;
  const points = touchPoints();
  const offered = offeredAt(event.clientX, event.clientY, points?.["hand" + hand.side]);
  if (!offered && readAlpha(event.clientX, event.clientY) <= 12) return;
  const zone = offered ? "hand" + hand.side :
    hitTouchZone(points, event.clientX, event.clientY, TOUCH_SCALE[companion.touchScale]);
  const takeHand = event.button === 0 && zone?.startsWith("hand") && (offered || canOfferHand());
  // 先判定是轻点还是搬家，按下的瞬间不移动窗口，避免原地轻点被算成拖动。
  if (!seat.active) noteInteraction(performance.now(), !!visits.asking() || !!gesture.reply);
  dragMoved = false;
  pressPoint = { zone, screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY };
  if (takeHand) {
    pendingIgnoreReady = false;
    if (offered) {
      bubbleEl.hidden = true;
      talkingUntil = 0;
    }
    hand.press(zone.at(-1), performance.now(), event);
    document.body.dataset.hand = "held";
    if (event.isTrusted) {
      try { document.body.setPointerCapture(event.pointerId); } catch { /* 松开或失焦时也会收手 */ }
    }
    setEmotion("smile", 1600, .72, false);
    return;
  }
  dragging = true;
  lastScreen = { x: event.screenX, y: event.screenY };
  window.pet.ignoreMouse(false);
});

window.addEventListener("pointerup", (event) => {
  if (hand.held) {
    if (event.button === 0) finishHold(event);
    return;
  }
  if (!dragging) return;
  const zone = pressPoint?.zone;
  dragMoved ||= movedFromPress(event);
  pressPoint = null;
  dragging = false;
  lastScreen = null;
  if (!dragMoved && event.button === 0) {
    if (seat.active) noteInteraction();
    const head = headRegion();
    if (visits.asking()?.type === "head" && (zone === "head" || zone === "hair" ||
        Math.hypot(event.clientX - head.x, event.clientY - head.y) < head.r * 1.1)) desktopCare("head");
    else if (companion.touchZones && zone && zone !== "body" && !visits.asking() && gesture.name !== "askHug") zoneTouch(zone);
    else onTap();
  } else {
    if (visits.current) noteInteraction();
    restartHoverHold();
  }
});

window.addEventListener("pointercancel", () => {
  dragging = false;
  pressPoint = lastScreen = null;
  releaseHand();
});
window.addEventListener("lostpointercapture", event => {
  if (hand.held && event.pointerId === hand.pointerId) releaseHand();
});
window.addEventListener("blur", () => {
  if (hand.held) releaseHand();
});
window.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  releaseHand();
  closeActionMenu();
  closeOutfitMenu();
  const alpha = readAlpha(event.clientX, event.clientY);
  if (menuOpen) return closeMenu();
  if (alpha <= 12 || chatOpen || !loaderEl.hidden || dayRoom.drawing) return;
  openMenu(event.clientX, event.clientY);
  window.pet.ignoreMouse(false);
});

function bone(name) {
  if (!mesh) return null;
  return mesh.skeleton.bones.find((b) => b.name === name) || null;
}

function setMorph(name, value) {
  const idx = morphIndex[name];
  if (idx == null || !mesh.morphTargetInfluences) return;
  // 内置模型的腮红是一层从面部内侧移出的薄片，停在中间会在鼻尖出现穿插斑纹。
  // 保留平滑的表情计时，仅在这层贴片真正显现时将它放到表面。
  if (name === "照れ" && (currentPmxKey === "1883" || BUILTIN_OUTFITS.some(o => o.pmx === currentPmxKey))) {
    mesh.morphTargetInfluences[idx] = value >= .41 ? 1 : 0;
  } else mesh.morphTargetInfluences[idx] = value;
}

function activeEmotion(now) {
  if (now < emotion.until) return emotion;
  // 来访常在空闲 45 秒后才开始。跑动和停步时抬头看人，别沿用待机时的困脸。
  if (visits.route || visits.current?.phase === "arrived") {
    return { name: "smile", until: 0, intensity: .78 };
  }
  if (hand.active || seat.active) return { name:"smile", intensity:.55, ownArms:true };
  const mood = sleep.stage === "awake" && !visits.current && mind.mood(companion);
  if (mood) return { name:mood.emotion, intensity:mood.intensity, ownArms:true };
  const idleName = now - lastInteract > 45000 ? "sleepy" : idleEmotionByHour();
  return { name: idleName, until: 0, intensity: idleName === "sleepy" ? 0.62 : 0.42 };
}

function applyEmotionMorphs(now, t, gestureMotion, spinMotion, bodyMotion) {
  const cur = activeEmotion(now);
  const smileEyes = Math.max(gestureMotion.smileEyes || 0, spinMotion.smileEyes || 0, bodyMotion.smileEyes || 0);
  const timedEyes = ((gestureMotion.wink != null || gestureMotion.smileEyes != null || gestureMotion.eyeClose != null) && gestureMotion.weight > 0)
    || spinMotion.ground > 0 || bodyMotion.wink != null || bodyMotion.smileEyes != null || bodyMotion.eyeClose > 0;
  if (Math.max(gestureMotion.wink || 0, bodyMotion.wink || 0, smileEyes, bodyMotion.eyeClose || 0, gestureMotion.eyeClose || 0) > .5)
    nextBlink = Math.max(nextBlink, now / 1000 + 2.4);
  // 动作自带眼神时，避免聊天表情或随机眨眼盖住节拍。
  const spec = timedEyes && EYE_LOCK.has(cur.name) ? EMOTIONS.smile : EMOTIONS[cur.name] || EMOTIONS.idle;
  if (smileEyes > 0) wantMorph("笑い", smileEyes);
  if (bodyMotion.wink > 0) wantMorph("ウィンク", bodyMotion.wink);
  heartExpression(gestureMotion, wantMorph);
  const pout = gestureMotion.kissPout || 0;
  if (pout > 0) wantMorph("う", pout * .91);
  for (const [name, weight] of Object.entries(spec.morphs)) {
    wantMorph(name, weight * cur.intensity * (name === "にこり" ? 1 - pout : 1));
  }

  if (!companionsBusy() && !visits.current && hoverSolid && hoverSince && now - hoverSince > 5000 && cur.name !== "angry") {
    wantMorph("照れ", 0.45);
    wantMorph("にこり", 0.35);
    // 被摸久了就害羞地摸摸脸
    if (!hoverGestured) hoverGestured = startGesture("touchFace");
  } else if (!hoverSolid) {
    hoverGestured = false;
  }
  if (dragging) wantMorph("びっくり", 0.35);

  // 睡着/犯困时不再随机换表情：星星眼、眨眼、脸红这些"精神很好"的小表情
  // 叠在闭着的眼睛上会瞬间出戏。
  if (!companionsBusy() && !visits.current && bubbleEl.hidden && now / 1000 > nextMicro && now >= emotion.until && !dragging && !spin.playing && !stomp.playing && !walker.active && sleep.blend < 0.01) {
    const r = Math.random();
    microCount += 1;
    if (r < 0.045) startSpin(1);
    else {
      const pick = MICRO_POOL[Math.floor(Math.random() * MICRO_POOL.length)];
      setEmotion(pick, 1400 + Math.random() * 900, 0.7 + Math.random() * 0.3, false);
    }
    nextMicro = now / 1000 + 12 + Math.random() * 16;
  }

  const lookUp = Math.max(0, -look.x * 2.2);
  const lookDown = Math.max(0, look.x * 2.2);
  if (lookUp > 0.02) wantMorph("上", lookUp);
  if (lookDown > 0.02) wantMorph("下", lookDown);

  const talking = now < talkingUntil;
  if (talking && !MOUTH_HOLD.has(cur.name) && !pout && !gestureMotion.eyeClose) {
    const vi = Math.floor(t * 7.5) % VISEMES.length;
    const w = 0.22 + Math.abs(Math.sin(t * 11)) * 0.5;
    wantMorph(VISEMES[vi], w);
    wantMorph("口", w * 0.55);
  }

  // 打瞌睡 / 睡着：眼皮完全跟着 sleep.blend 走，同时停掉自动眨眼——
  // 已经闭着的眼睛再"眨"一下，会在眼皮上闪一个跳变。
  const eyesShut = Math.max(eyeCloseAmount(sleep.blend), gestureMotion.eyeClose || 0);
  if (eyesShut > 0.002) {
    wantMorph("まばたき", eyesShut);
    wantMorph("眨眼", eyesShut);
    wantMorph("blink", eyesShut);
  } else {
    const blinking = now < blinkUntil;
    if (!timedEyes && (!EYE_LOCK.has(cur.name) || blinking)) {
      if (now / 1000 > nextBlink) {
        blinkUntil = now + 130;
        nextBlink = now / 1000 + 2.2 + Math.random() * 3.2;
      }
      if (now < blinkUntil) {
        wantMorph("まばたき", 1);
        wantMorph("眨眼", 1);
        wantMorph("blink", 1);
      }
    }
  }
}

function fitCamera() {
  if (!mesh) return;
  if (!mesh.boundingBox) mesh.computeBoundingBox();
  const box = mesh.boundingBox;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const fov = (camera.fov * Math.PI) / 180;
  const half = Math.tan(fov / 2);
  // 模型高度约占窗口 68% 并整体下移，顶部 ~28% 留给对话气泡
  const dist = Math.max((size.y * 0.74) / half, (size.x * 0.5) / half / camera.aspect);
  const focusY = center.y + size.y * 0.18;
  camera.position.set(center.x, focusY, dist);
  camera.lookAt(center.x, focusY + size.y * 0.02, 0);
}

function maybeStartAutoWalk(now) {
  if (dayRoom.quiet || companionsBusy() || visits.current) return;
  if (!walkModeEnabled) {
    walker.nextAutoAt = Infinity;
    return;
  }
  if (walker.active || now < walker.nextAutoAt) return;
  const state = actionState(now);
  const blocked =
    dragging || hoverSolid || menuOpen || actionMenuOpen || outfitMenuOpen || chatOpen ||
    state.spin || state.gesture || state.stomp || sleep.blend > 0.05;
  if (blocked) {
    scheduleAutoWalk(now);
    return;
  }
  startWalking({ manual: false });
}

// 边界感：靠近墙时头偏向墙看一眼。越近偏得越多，最大约 20°
// 阈值取 40px：按当前步速约 3~7 秒前开始偏头，既不会太早也不会撞上才反应
const WALL_GLANCE_THRESHOLD = 40;
const WALL_GLANCE_MAX = 0.35;
function computeWallGlance() {
  if (!walker.active) return 0;
  const d = walker.distToEdge;
  if (!Number.isFinite(d) || d >= WALL_GLANCE_THRESHOLD) return 0;
  const intensity = 1 - d / WALL_GLANCE_THRESHOLD;
  return intensity * intensity * WALL_GLANCE_MAX * (walker.direction < 0 ? -1 : 1);
}

function updateWalking(now, dt) {
  if (walker.active && !walker.manual && now >= walker.stopAt) stopWalking();
  maybeStartAutoWalk(now);

  const targetBlend = walker.active ? 1 : 0;
  // 被打断时收得比自然停下更快，避免走路姿态糊在下一个动作上
  const blendK = 1 - Math.exp(-dt * (walker.active ? 7 : walker.fading ? 16 : 9));
  walker.blend += (targetBlend - walker.blend) * blendK;
  if (!walker.active && walker.blend < 0.001) {
    walker.blend = 0;
    walker.fading = false;
    walker.brisk = false;
  }

  const targetYaw = facingYawForDirection(walker.direction, walker.blend, walker.brisk) * (1 - .8 * hand.weight);
  const yawK = 1 - Math.exp(-dt * 8);
  walker.facingYaw += (targetYaw - walker.facingYaw) * yawK;

  // 边界感：头偏向墙的方向看（lerp 平滑，避免步进抖动）
  const targetGlance = computeWallGlance();
  const glanceK = 1 - Math.exp(-dt * 5);
  walker.glanceY += (targetGlance - walker.glanceY) * glanceK;

  if (
    walker.active &&
    !walker.stepPending &&
    now - walker.lastStepAt >= 33 &&
    window.pet &&
    typeof window.pet.walkStep === "function"
  ) {
    const elapsed = Math.min(120, Math.max(33, now - walker.lastStepAt));
    walker.lastStepAt = now;
    const route = visits.route;
    const generation = walker.generation;
    const remaining = hand.held ? Math.round(hand.remaining) : route?.remaining ?? Infinity;
    const motion = stride(elapsed, window.innerHeight, walker.blend, remaining, walker.stepError);
    walker.stepError = motion.error;
    if (!motion.step) return sampleWalkMotion((now - walker.startedAt) / 1000, walker.blend, walker.brisk, walker.direction);
    walker.stepPending = true;
    Promise.resolve(window.pet.walkStep(walker.direction, motion.step))
      .then((result) => {
        if (generation !== walker.generation) return;
        if (hand.held) {
          hand.x -= Number(result?.movedX) || 0;
          if (result?.hitEdge) hand.edge = Math.sign(result.movedX) || walker.direction;
          else if (result?.movedX) hand.edge = 0;
          return;
        }
        if (route) {
          visits.moved(route, result, performance.now());
          return;
        }
        if (result && (result.direction === -1 || result.direction === 1)) {
          const hitEdge = result.hitEdge === true;
          walker.direction = result.direction;
          if (Number.isFinite(result.distToEdge)) walker.distToEdge = result.distToEdge;
          if (hitEdge) bounceOffWall();
        }
      })
      .catch((err) => {
        if (route && generation === walker.generation) visits.moved(route, null, performance.now());
        console.warn("walk step failed", err);
      })
      .finally(() => {
        if (generation === walker.generation) walker.stepPending = false;
      });
  }

  return sampleWalkMotion((now - walker.startedAt) / 1000, walker.blend, walker.brisk, walker.direction);
}

// 睡觉时不该发生的事：自己走路、插播待机微动作、随机换表情。
// 判断放在一处，免得四处各写一份条件然后慢慢漂。
function sleepBlockedByAction(now) {
  return Boolean(
    bodyAct.name || gesture.name || spin.playing || stomp.playing || walker.active ||
    dragging || hoverSolid || chatOpen || menuOpen || actionMenuOpen || outfitMenuOpen ||
    now < talkingUntil || !mesh
  );
}

// 打瞌睡 / 睡觉的推进：状态机、权重平滑、眼皮都在 sleep.mjs 里，
// 这里只负责把"多久没理我"和"是不是正在忙"喂进去（同一份逻辑单测也跑）。
function updateSleep(now, dt) {
  const idleMs = sleep.forceIdleMs != null ? sleep.forceIdleMs : now - lastInteract;
  const busy = companionsBusy() || sleepBlockedByAction(now);
  // 自己犯困不算用户互动。动作结束后沿用原计时，避免反复揉眼或推迟入睡。
  const occupied = busy || !!visits.current || !!idleAct.name || chatBusy || !!pendingOutfit ||
    document.hidden || !loaderEl.hidden || !bubbleEl.hidden;
  if (eyeRub.shouldStart({ idleMs, busy: occupied, enabled: companion.eyeRub }) && startGesture("rubEyes")) {
    setEmotion(actionById("rubEyes").emotion, gesture.duration, .9, false);
  }
  const next = stepSleep(sleep, { idleMs, busy, dt });
  sleep.stage = next.stage;
  sleep.blend = next.blend;
  return sleep.blend;
}

// 待机微动作的调度与采样。只有"完全空闲"（没有动作、没在走、没拖动、没开菜单）
// 才会被排进来；用户一有动作就立刻收掉，避免和真实动作抢通道。
function updateIdleMotion(now) {
  if (idleAct.name && now - idleAct.start >= idleAct.duration) idleAct.name = "";
  if (!idleAct.name) {
    if (!nextIdleAt) nextIdleAt = now + 12000 + Math.random() * 9000;
    // 犯困/睡着时不再插播待机微动作：那些都是"精神很好"的小动作
    const busy = Boolean(
      bodyAct.name || gesture.name || spin.playing || stomp.playing || walker.active ||
      dragging || chatOpen || menuOpen || actionMenuOpen || outfitMenuOpen || !mesh ||
      sleep.blend > 0.01 || visits.current || companionsBusy()
    );
    if (!busy && now >= nextIdleAt && IDLE_MOTION_IDS.length) {
      startIdleMotion(mind.idle(companion) ?? pickIdleMotion(), now);
      nextIdleAt = now + 18000 + Math.random() * 27000;
    }
  }
  if (!idleAct.name) return null;
  const p = Math.min(1, (now - idleAct.start) / Math.max(1, idleAct.duration));
  // 理头发没有加性曲线，画面由 gesture 槽负责。
  return idleMotion(idleAct.name, p);
}

// 启动一条待机微动作。带 gesture 的委托给手势系统（要手部 IK），
// 其余的是纯加性曲线；两种情况都顺带配个表情。
function startIdleMotion(name, now = performance.now()) {
  const duration = idleMotionDuration(name);
  if (!duration) return false;
  const gestureName = idleMotionGesture(name);
  if (gestureName && !startGesture(gestureName)) return false;
  idleAct.name = name;
  idleAct.start = now;
  idleAct.duration = duration;
  const emotion = idleMotionEmotion(name);
  if (emotion) {
    if (EMOTIONS[emotion]) setEmotion(emotion, duration + 400, 0.9, false);
    else console.warn("taffy: 待机微动作 " + name + " 声明的表情 " + emotion + " 不存在");
  }
  return true;
}

// 什么时候需要满帧：交互、动作、说话、眨眼、加载中……
// 其余时间（纯待机呼吸）压到 30fps，桌宠常驻一天能省一半 GPU
function isBusyFrame(now) {
  return (
    dragging || hoverSolid || menuOpen || actionMenuOpen || outfitMenuOpen || chatOpen ||
    !!gesture.name || !!bodyAct.name || !!idleAct.name || spin.playing || stomp.playing ||
    hand.active || hand.weight || (seat.weight > 0 && seat.weight < 1) ||
    walker.active || actionFade.active || now < talkingUntil || now < blinkUntil ||
    !loaderEl.hidden
  );
}

let lastDrawAt = 0;

function tick() {
  requestAnimationFrame(tick);
  // 窗口被最小化/隐藏时不做任何 GPU 工作；并把时钟吃掉，回来时动画不会跳
  if (document.hidden) {
    clock.getDelta();
    return;
  }
  const now = performance.now();
  const interval = isBusyFrame(now) ? 1000 / 60 : 1000 / 30;
  if (now - lastDrawAt < interval - 1.5) return;
  lastDrawAt = now;
  flushPendingIgnore();
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.getElapsedTime();
  // 推进被打断动作的淡出，必须早于下面任何 withFade
  actionFade.tick(dt);

  if (mesh) {
    if (settingsReady) dayRoom.tick(now);
    visits.tick(now, sleep.forceIdleMs ?? now - lastInteract);
    tickCompanion(now, dt);
    const cur = activeEmotion(now);
    const pose = EMOTION_POSE[cur.name] || {};
    // 打瞌睡 / 睡觉：状态由"多久没互动"决定，姿态按 blend 叠在待机呼吸上
    updateSleep(now, dt);
    const idleMotion = sampleRestMotion(t, sleep.blend);
    lastRest = { breath: idleMotion.breath, headX: idleMotion.headX, centerY: idleMotion.centerY };
    const stompProgress = stomp.playing
      ? Math.min(1, (now - stomp.start) / stomp.duration)
      : 1;
    const stompMotion = withFade(sampleStompPose(stompProgress), "stomp");
    if (stomp.playing && stompProgress >= 1) stomp.playing = false;
    const actProgress = bodyAct.name
      ? Math.min(1, (now - bodyAct.start) / Math.max(1, bodyAct.duration))
      : 1;
    // activeAct = 只在播的那条曲线。handW 和手位偏移必须用它：
    // actMotion 已经混进了残影，拿它算权重会把带淡出的量算两遍。
    const activeAct = bodyAct.name
      ? bodyMotion(bodyAct.name, actProgress) || BODY_REST
      : BODY_REST;
    // 待机微动作加到同一条加性通道上（它没有 handW，所以不影响手位 IK）
    const idleNow = updateIdleMotion(now);
    const actMotion = withFade(idleNow ? addMotion(activeAct, idleNow) : activeAct, "body");
    if (bodyAct.name && actProgress >= 1) bodyAct.name = "";
    const walkMotion = updateWalking(now, dt);
    const pk = 1 - Math.exp(-dt * 8);
    poseCur.headX += ((pose.headX || 0) - poseCur.headX) * pk;
    poseCur.headY += ((pose.headY || 0) - poseCur.headY) * pk;
    const handTilt = hand.weight * (hand.side === "R" ? .055 : -.055);
    poseCur.headZ += ((pose.headZ || 0) + handTilt - poseCur.headZ) * pk;
    poseCur.upperX += ((pose.upperX || 0) - poseCur.upperX) * pk;
    poseCur.bounce += ((pose.bounce || 0) - poseCur.bounce) * pk;
    const ownArms = companionsBusy() || cur.ownArms || gestureControlsArms(gesture.name);
    poseCur.armR += ((ownArms ? 0 : pose.armR || 0) - poseCur.armR) * pk;
    poseCur.armL += ((ownArms ? 0 : pose.armL || 0) - poseCur.armL) * pk;
    poseCur.elbow += ((ownArms ? 0 : pose.elbow || 0) - poseCur.elbow) * pk;

    const spinMotion = withFade(updateSpin(now), "spin");
    // 转圈被中断后朝向继续转回正面，而不是硬切回 0
    if (!spin.playing && Math.abs(spin.yaw) > 1e-4) {
      spin.yaw *= Math.exp(-dt * 7);
      if (Math.abs(spin.yaw) < 1e-4) spin.yaw = 0;
    }
    if (!spin.playing && mesh) mesh.rotation.y = walker.facingYaw + spin.yaw;
    // 悬停/拖动时看光标本身；否则看主进程送来的全局光标方向（视线跟随）
    const pointerDriven = hoverSolid || dragging || hand.held;
    const gazeX = pointerDriven ? lastPointer.nx : gaze.nx;
    const gazeY = pointerDriven ? lastPointer.ny : gaze.ny;
    // 睡着的时候不追光标：闭着眼睛还跟着鼠标转头，一眼就出戏
    const gazeAwake = 1 - Math.min(1, sleep.blend);
    const lookTargetY = !spin.playing ? gazeX * 0.38 * gazeAwake * (1 - (walker.brisk ? .56 * walker.blend : 0)) : 0;
    const lookTargetX = !spin.playing ? gazeY * -0.16 * gazeAwake : 0;
    const lk = 1 - Math.exp(-dt * 6);
    look.y += (lookTargetY - look.y) * lk;
    look.x += (lookTargetX - look.x) * lk;

    // 手势进度：使用带缓入、停留和回收的动作曲线。
    let gSpec = null;
    let gestureProgress = 0;
    // activeGesture 只含正在播的那条曲线；IK 手位偏移必须用它，免得和残影叠加算两遍。
    let activeGesture = GESTURE_REST;
    const poseTime = dayRoom.poseTime(now);
    if (gesture.name && poseTime < gesture.start + gesture.duration) {
      gSpec = gesture.name;
      gestureProgress = Math.max(0, Math.min(1, (poseTime - gesture.start) / gesture.duration));
      const sampled = currentGesture(gestureProgress);
      if (sampled) {
        activeGesture = sampled;
      }
    } else if (gesture.name) {
      // 只在完整回抱收手时决定是否送飞吻。被拖动、换动作或婉拒时不留延迟任务。
      const hugged = !!gesture.reply;
      gesture.name = "";
      gesture.reply = null;
      gesture.inviting = false;
      if (hugged && !document.hidden && !dragging && !chatBusy && !chatOpen && !pendingOutfit &&
          !menuOpen && !actionMenuOpen && !outfitMenuOpen &&
          Math.random() < kissChance(readSave(), companion) && startGesture("blowKiss")) {
        const kiss = actionById("blowKiss");
        setEmotion(kiss.emotion, gesture.duration, 1, false);
        showBubble(respond("kiss").line || kiss.line, 2250);
      }
    }
    // 加性通道（头/躯干/肩）用混合后的版本：正在播的 + 被打断的残影
    const gestureMotion = withFade(activeGesture, "gesture");
    // 手抬到脸附近时减少鼠标对头部的牵引，回位后再恢复。
    const nearFace = name => name === "peekaboo" || name === "highFive" ||
      name === "blowKiss" || name === "askHug" || name === "rubEyes" ||
      name === "askPat" || name === "askFish" || name === "careJoy" ||
      name === "kittenPaws" || name === "pinkyPromise" || name === "twinkle" ||
      name === "touchFace" || name === "peace" || name === "hairTuck" ||
      name === "singleHeart" || name === "doubleHeart";
    const fading = actionFade.get("gesture");
    const follow = 1 - 0.9 * Math.sqrt(Math.max(bodyAct.name === "sneeze" ? activeAct.handW || 0 : 0,
      nearFace(gSpec) ? activeGesture.weight : 0,
      nearFace(fading?.spec?.name) ? fading.weight * fading.motion.weight : 0));

    applyMotionPose(mesh, {
      idle: idleMotion, spin: spinMotion, stomp: stompMotion, walk: walkMotion,
      body: actMotion, activeBody: activeAct, bodyName: bodyAct.name,
      gesture: gestureMotion, activeGesture, gestureName: gSpec, gestureProgress,
      walkWeight: walker.blend, fade: actionFade, facing: walker.facingYaw + spin.yaw,
      time: t, expression: poseCur, talking: now < talkingUntil,
      look: { x: look.x * follow, y: (look.y + walker.glanceY) * follow },
    });
    applyEmotionMorphs(now, t, gestureMotion, spinMotion, actMotion);
    if (actMotion.eyeClose > 0) {
      for (const name of ["まばたき", "眨眼", "blink"]) wantMorph(name, actMotion.eyeClose);
    }
    flushMorphs(poseTime < now ? .19 : dt);

    // 头发跟随：读这一帧"头转多快"，给头发骨骼加一点滞后和回弹
    if (secondaryRig && secondaryRig.enabled) {
      // 转圈：全程完全不动会像整颗头焊死，留一点拖尾；转完 300ms 内收住不回弹
      if (spin.playing) spinDriveUntil = now + 300;
      const drive = spin.playing ? 0.35 : now < spinDriveUntil ? 0 : 1;
      secondaryRig.update(dt, drive);
      mesh.updateMatrixWorld(true);
    }
    if (seat.weight || seatVisible) {
      // 站立时为动作预留的底部空间，坐下时收窄到凳脚下方。
      mesh.position.y = -.62 * seat.weight;
      applySeatPose(mesh, { weight: seat.weight, time: t, swing: companion.seatSwing });
      seatVisible = !!seat.weight;
    }
    if (hand.weight) {
      applyHandHold(mesh, { side: hand.side, weight: hand.weight, grip: hand.grip, time:t, dx:hand.dx, dy:hand.dy });
    }
    if (hand.offered) {
      const palm = touchPoints()?.["hand" + hand.side];
      if (palm) {
        handHint.hidden = false;
        const size = Math.max(20, 2.4 * palm.r);
        Object.assign(handHint.style, { left:palm.x+"px", top:palm.y+"px", width:size+"px", height:size+"px" });
      }
    }
  }

  renderer.setRenderTarget(colorTarget);
  renderer.setClearColor(CHROMA, 1);
  renderer.clear();
  renderer.render(scene, camera);

  renderer.setRenderTarget(null);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(quadScene, quadCam);

  // 同一张抠像再画进 256² 的 mask，给 pointermove 做命中检测
  renderer.setRenderTarget(maskTarget);
  renderer.clear();
  renderer.render(quadScene, quadCam);
  renderer.setRenderTarget(null);
  dayRoom.afterFrame(now);
}

window.addEventListener("resize", () => {
  layoutPetView();
});
resizeTargets();

setLoaderStatus("正在检查小菲的模型喵…");
// QA 用（tools/qa-fade.js 会在隐藏窗口里逐帧读）：把关键骨骼的当前旋转和
// 淡出层状态暴露成只读快照，用来判断"打断动作的那一帧有没有跳变"。只读，无副作用。
globalThis.__petDebug = () => {
  const pick = (b) => (b ? { x: b.rotation.x, y: b.rotation.y, z: b.rotation.z } : null);
  const fades = [];
  for (const slot of ["body", "gesture", "spin", "stomp"]) {
    const residual = actionFade.get(slot);
    if (residual) fades.push({ slot, weight: residual.weight, spec: residual.spec });
  }
  return {
    build: BUILD_STAMP,
    day: dayRoom.snapshot(),
    companion: { seat:seat.active, seatWeight:seat.weight, hand:hand.held, offered:hand.offered,
      grip:hand.grip, handWeight:hand.weight, side:hand.side, lastTouch, mood:mind.mood(companion), replaying },
    zones: touchPoints(),
    visit: { phase: visits.current?.phase || null, requested: visits.asking()?.type || null,
      due: visits.due, offset: visits.current?.offset || 0, brisk: walker.brisk, blend: walker.blend },
    outfit: OUTFITS[outfitIndex]?.id,
    model: currentPmxKey,
    outfitLoading: pendingOutfit?.id || null,
    rig: rigReport,
    emotion: activeEmotion(performance.now()).name,
    idle: idleAct.name || null,
    armL: pick(bone("左腕D")),
    armR: pick(bone("右腕D")),
    elbowR: pick(bone("右ひじD")),
    head: pick(bone("頭")),
    gesture: gesture.name || null,
    hugging: Boolean(gesture.reply),
    pout: morphCurrent["う"] || 0,
    wink: morphCurrent["ウィンク"] || 0,
    action: bodyAct.name || null,
    fades,
    // 打瞌睡 / 睡觉：stage 是算出来的状态，blend 是它实际作用在姿态和眼皮上的权重
    micro: microCount,
    // 待机/睡意混合后的通道：headX 睡着是 0.12~0.24，醒着是 ±0.018
    rest: lastRest,
    sleep: {
      stage: sleep.stage,
      blend: sleep.blend,
      eyesShut: eyeCloseAmount(sleep.blend),
      // 真正写进 morph 的眨眼权重：眼皮是不是"真的"闭上了，看这个而不是看 blend
      blink: Math.max(
        morphCurrent["まばたき"] || 0,
        morphCurrent["眨眼"] || 0,
        morphCurrent["blink"] || 0
      ),
      idleMs: sleep.forceIdleMs != null ? sleep.forceIdleMs : performance.now() - lastInteract,
    },
  };
};

// QA 用：伪造"已经放了多少毫秒没人理"。传 null 取消伪造，回到真实计时。
globalThis.__petDebug.setIdleMs = (ms) => {
  sleep.forceIdleMs = ms == null ? null : Math.max(0, Number(ms) || 0);
  return sleep.forceIdleMs;
};

// QA 用：直接触发一次"点击"，用来端到端验证连点升级时的台词不会叠
globalThis.__petDebug.tap = () => {
  onTap();
  return true;
};

// QA 用：强制立刻播一段待机微动作（tools/qa-idle.js 会逐个截图）
globalThis.__petDebug.forceIdle = (name) => startIdleMotion(name);

textureLoadErrors.clear();
setLoaderProgress(0);
pmxLoader.load(
  BASE_PMX,
  (object) => {
    bindMesh(prepareHands(object), "1883");
    if (!clothMaterials(object).length) console.warn("taffy: no cloth materials found, outfits disabled");
    // 表情 morph 自检：和骨骼一样，缺了是**静默失效**（脸不动、不报错）。
    // 基础 morph 是分功能的，情绪 morph 按 EMOTIONS 表逐个表情检查。
    const morphReport = morphRigReport(
      [...BASE_MORPH_GROUPS, ...emotionMorphGroups(EMOTIONS)],
      Object.keys(morphIndex)
    );
    rigReport = { ...rigReport, morph: morphReport };

    // 贴图自检：换装时路径对不上会变成白模，不报错但一眼就不对。
    // 贴图是异步解出来的（模型回调时图片可能还在飞），所以轮询等到齐再判。
    const materials = (Array.isArray(object.material) ? object.material : [object.material]).filter(
      Boolean
    );
    const checkTextures = (attempt) => {
      // 最多等 6 秒；等不到就按当时的状态判，宁可报错也不要静默
      if (!texturesSettled(materials) && attempt < 60) {
        setTimeout(() => checkTextures(attempt + 1), 100);
        return;
      }
      const infos = materials.map(materialInfo);
      const texReport = textureReport(infos);
      const matReport = materialReport(infos);
      const loadReport = textureLoadErrors.report();
      const texture = { ...texReport, loadOk: loadReport.ok, failedUrls: loadReport.failed };
      rigReport = { ...rigReport, texture, material: matReport };
      if (!matReport.ok) {
        console.warn(
          "taffy: 材质参数不可用（渲染会坏） ——\n  " + matReport.unreadable.join("\n  ")
        );
      }
      if (!texture.ok || !texture.loadOk) {
        const lines = [
          ...texture.broken.map((n) => "贴图没加载出来：" + n),
          ...texture.failedUrls.map((u) => "贴图请求失败：" + u),
        ];
        console.warn("taffy: 贴图有问题（会变白模） ——\n  " + lines.join("\n  "));
      }
    };
    checkTextures(0);
    if (morphReport.missingOptional.length) {
      console.info(
        "taffy: 表情 morph 不全（效果打折） ——\n  " + morphReport.missingOptional.join("\n  ")
      );
    }
    if (morphReport.missingCritical.length) {
      console.warn(
        "taffy: 表情 morph 缺失，以下功能会失效 ——\n  " + morphReport.missingCritical.join("\n  ")
      );
    }

    // 音效素材很小（总共 126KB），模型起来后直接预载
    preloadSounds();
  },
  undefined,
  (err) => {
    console.error("pmx error", err && err.message ? err.message : err);
    setLoaderError("模型没钻出来喵，看看 借物.txt 和 models 文件夹。");
  }
);
