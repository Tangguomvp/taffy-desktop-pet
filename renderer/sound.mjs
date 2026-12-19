// 声音播放。素材：音效是 tools/make-sounds.mjs 合成的，语音是 tools/fetch-voice.mjs 切的。
//
// 用 <audio> 而不是 Web Audio：渲染层是 file:// 加载的，fetch/XHR 读本地文件在
// Chromium 里并不可靠（就算关了 webSecurity 也时常拿不到），而 <audio src> 天然支持。
//
// ---------------------------------------------------------------------------
// 语音通道的规则（这块被叠音坑过两次，所以定得很死）：
//
//   1. **同一时刻只允许一个语音节点存在**。
//      换台词时旧的先淡出 90ms，淡出**真正结束**（回调，不是定时器估算）之后
//      才起新的。不靠"估计多久"，所以物理上不可能同时有两句在响。
//   2. 淡出期间又来新 cue → 只更新队列（单槽，后来的覆盖先来的），
//      不会插一个节点进正在淡出的窗口。
//   3. 同一句还在念 → 直接忽略，不重头再来（否则会听到"谢…谢…谢喵"）。
//   4. 动作被打断 → stopAllSounds() 清掉当前和队列。
//
// 音效（呼噜/跺脚/应答）可以叠，但同名音有 90ms 去重。
// ---------------------------------------------------------------------------

const SFX = {
  purr: "purr.wav",
  thud: "thud.wav",
  blip: "blip.wav",
  chirp: "chirp.wav",
  swoosh: "swoosh.wav",
};

const VOICES = {
  tap: "tap.wav",
  touch: "touch.wav",
  stomp: "stomp.wav",
  peace: "peace.wav",
  done: "done.wav",
  error: "error.wav",
};

const FALLBACK = {
  tap: "blip",
  touch: "purr",
  stomp: "thud",
  peace: "chirp",
  done: "blip",
  error: "blip",
};

const SFX_BASE = new URL("../assets/sfx/", import.meta.url).href;
const VOICE_BASE = new URL("../assets/voice/", import.meta.url).href;

const CUE_DEBOUNCE = 150; // 同一句的最短重触发间隔
const SFX_DEBOUNCE = 90; // 同一个音效的最短重触发间隔
const FADE_MS = 90; // 换台词时旧的那句淡出多久

let volume = 0.7;
let muted = false;
let voiceOn = true;
let warned = false;

const sfxTemplates = new Map();
const voiceTemplates = new Map();
const voiceReady = new Map(); // undefined = 未探测；false = 确认没有这个文件
const cueAt = new Map();
const sfxAt = new Map();

// 语音通道：当前唯一节点 + 正在淡出的那个 + 单槽队列
let currentVoice = null;
let currentCue = null;
let fadingVoice = null;
let queuedVoice = null;

const activeSfx = new Map();
const stats = { voiceStarts: 0, voiceStops: 0, voiceOverlapPeak: 0 };

function makeTemplate(url, onMissing) {
  const audio = new Audio(url);
  audio.preload = "auto";
  if (onMissing) audio.addEventListener("error", onMissing, { once: true });
  try {
    audio.load();
  } catch {}
  return audio;
}

export function preloadSounds({ voices = true } = {}) {
  for (const [name, file] of Object.entries(SFX)) {
    if (sfxTemplates.has(name)) continue;
    try {
      sfxTemplates.set(name, makeTemplate(SFX_BASE + file));
    } catch {}
  }
  if (!voices) return;
  for (const [cue, file] of Object.entries(VOICES)) {
    if (voiceTemplates.has(cue)) continue;
    try {
      voiceTemplates.set(cue, makeTemplate(VOICE_BASE + file, () => voiceReady.set(cue, false)));
    } catch {
      voiceReady.set(cue, false);
    }
  }
}

export function configureSound(next = {}) {
  if (Number.isFinite(next.volume)) volume = Math.min(1, Math.max(0, next.volume));
  if (typeof next.muted === "boolean") muted = next.muted;
  if (typeof next.voice === "boolean") voiceOn = next.voice;
}

export function soundState() {
  return {
    volume,
    muted,
    voice: voiceOn,
    activeVoiceCue: currentCue,
    liveVoiceNodes: (currentVoice ? 1 : 0) + (fadingVoice ? 1 : 0),
    ...stats,
  };
}

export function soundDebug() {
  return {
    activeVoiceCue: currentCue,
    activeVoiceCount: currentVoice ? 1 : 0,
    // 真正在响的节点数（含正在淡出的）—— "有没有叠"的硬指标，最多只能是 1
    liveVoiceNodes: (currentVoice ? 1 : 0) + (fadingVoice ? 1 : 0),
    pendingVoiceCue: queuedVoice ? queuedVoice.cue : null,
    fading: Boolean(fadingVoice),
    activeSfx: [...activeSfx.keys()],
    ...stats,
  };
}

// 淡出：到点了才 pause 并调用 done。done 是唯一的"结束信号"，
// 不依赖 pause/ended 事件（离屏环境下 play() 被拦时这些事件不触发）
function fadeOut(node, done) {
  const from = Number(node.volume) || 0;
  const steps = Math.max(1, Math.round(FADE_MS / 16));
  let i = 0;
  const timer = setInterval(() => {
    i += 1;
    try {
      node.volume = Math.max(0, from * (1 - i / steps));
      if (i >= steps) {
        clearInterval(timer);
        try {
          node.pause();
          node.currentTime = 0;
        } catch {}
        if (done) done();
      }
    } catch {
      clearInterval(timer);
      if (done) done();
    }
  }, 16);
}

function startNode(template, gain) {
  const node = template.cloneNode(true);
  node.volume = Math.min(1, Math.max(0, volume * gain));
  const started = node.play();
  if (started && typeof started.catch === "function") {
    started.catch((error) => {
      if (warned) return;
      warned = true;
      // 首次播放被自动播放策略拦下是正常的：记一次就够，别刷屏
      console.info("taffy: 声音暂时播不了（要先有一次点击）", error && error.message);
    });
  }
  return node;
}

function startVoiceNow(spec) {
  currentVoice = startNode(spec.template, spec.gain);
  currentCue = spec.cue;
  queuedVoice = null;
  stats.voiceStarts += 1;
  const node = currentVoice;
  node.addEventListener(
    "ended",
    () => {
      if (currentVoice === node) {
        currentVoice = null;
        currentCue = null;
      }
    },
    { once: true }
  );
  stats.voiceOverlapPeak = Math.max(
    stats.voiceOverlapPeak,
    (currentVoice ? 1 : 0) + (fadingVoice ? 1 : 0)
  );
}

// 开始淡出当前这句；淡完再起队列里的（最多等一个）
function beginFade() {
  if (fadingVoice || !currentVoice) return;
  const node = currentVoice;
  currentVoice = null;
  currentCue = null;
  fadingVoice = node;
  stats.voiceStops += 1;
  fadeOut(node, () => {
    if (fadingVoice === node) fadingVoice = null;
    const next = queuedVoice;
    queuedVoice = null;
    if (next) startVoiceNow(next);
  });
}

export function stopVoice() {
  queuedVoice = null;
  if (currentVoice) beginFade();
}

export function stopAllSounds() {
  stopVoice();
  for (const [name, node] of activeSfx) {
    fadeOut(node);
    activeSfx.delete(name);
  }
}

export function playSound(name, gain = 1) {
  if (muted || volume <= 0) return false;
  const template = sfxTemplates.get(name);
  if (!template) return false;
  const now = performance.now();
  if (now - (sfxAt.get(name) || 0) < SFX_DEBOUNCE) return false;
  sfxAt.set(name, now);

  const previous = activeSfx.get(name);
  if (previous) fadeOut(previous);
  try {
    const node = startNode(template, gain);
    activeSfx.set(name, node);
    node.addEventListener("ended", () => {
      if (activeSfx.get(name) === node) activeSfx.delete(name);
    });
    return true;
  } catch (error) {
    if (!warned) {
      warned = true;
      console.warn("taffy: 音效播放失败", error && error.message);
    }
    return false;
  }
}

// 统一的"播一个提示音"入口：先试语音，文件缺失就退回该 cue 的音效。
export function playCue(cue, gain = 1) {
  if (muted || volume <= 0) return false;
  const now = performance.now();
  if (now - (cueAt.get(cue) || 0) < CUE_DEBOUNCE) return false;
  cueAt.set(cue, now);

  const template = voiceOn && voiceReady.get(cue) !== false ? voiceTemplates.get(cue) : null;
  if (template) {
    // 同一句还在念：忽略，不重头再来
    if (currentCue === cue && currentVoice) return false;
    const spec = { template, cue, gain };
    if (!currentVoice && !fadingVoice) {
      startVoiceNow(spec);
      return true;
    }
    if (!currentVoice && fadingVoice) {
      // 正在淡出：只更新队列，绝不插一个节点进这个窗口
      queuedVoice = spec;
      return true;
    }
    queuedVoice = spec;
    beginFade();
    return true;
  }

  const fallback = FALLBACK[cue];
  return fallback ? playSound(fallback, gain) : false;
}
