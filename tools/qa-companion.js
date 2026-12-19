// 伴随功能的端到端验收：视线跟随 / AI 状态驱动 / 音效素材可解码。
// 用法: .\node_modules\electron\dist\electron.exe tools\qa-companion.js
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "qa");
const SFX = ["purr", "thud", "blip", "chirp", "swoosh"];
const VOICES = ["tap", "touch", "stomp", "peace", "done", "error"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let failed = false;
  const win = new BrowserWindow({
    width: 420,
    height: 700,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "qa-preload.js"),
      contextIsolation: true,
      backgroundThrottling: false,
      offscreen: true,
    },
  });
  const run = (code) => win.webContents.executeJavaScript(code);
  const emit = (msg) => run("window.__qaEmitTray(" + JSON.stringify(msg) + ")");
  const debug = async () => JSON.parse(await run("JSON.stringify(window.__petDebug())"));

  try {
    await win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      if (await run("Boolean(document.getElementById('loader')?.hidden && globalThis.__petDebug)")) break;
      await sleep(200);
    }

    // ---- 1. 音效素材能不能解码 ----
    const raw = await run(
      "(async () => { const files = " + JSON.stringify(SFX) + "; const out = {};" +
        "for (const name of files) { out[name] = await new Promise((resolve) => {" +
        "  const audio = new Audio('../assets/sfx/' + name + '.wav');" +
        "  audio.addEventListener('loadedmetadata', () => resolve({ ok: true, seconds: +audio.duration.toFixed(2) }));" +
        "  audio.addEventListener('error', () => resolve({ ok: false, error: 'load-error' }));" +
        "  setTimeout(() => resolve({ ok: false, error: 'timeout' }), 5000); }); }" +
        "return JSON.stringify(out); })()"
    );
    const sounds = JSON.parse(raw);
    for (const name of SFX) {
      const info = sounds[name];
      if (!info || !info.ok || !(info.seconds > 0)) {
        console.log("FAIL 音效解码失败：" + name + " " + JSON.stringify(info));
        failed = true;
      } else {
        console.log("  sfx " + name.padEnd(7) + info.seconds + "s");
      }
    }

    // ---- 1b. 语音台词能不能解码（缺文件时 playCue 会自动退回音效，不算错） ----
    const voiceRaw = await run(
      "(async () => { const files = " + JSON.stringify(VOICES) + "; const out = {};" +
        "for (const name of files) { out[name] = await new Promise((resolve) => {" +
        "  const audio = new Audio('../assets/voice/' + name + '.wav');" +
        "  audio.addEventListener('loadedmetadata', () => resolve({ ok: true, seconds: +audio.duration.toFixed(2) }));" +
        "  audio.addEventListener('error', () => resolve({ ok: false, error: 'missing' }));" +
        "  setTimeout(() => resolve({ ok: false, error: 'timeout' }), 5000); }); }" +
        "return JSON.stringify(out); })()"
    );
    const voices = JSON.parse(voiceRaw);
    const voiceCount = VOICES.filter((n) => voices[n] && voices[n].ok).length;
    for (const name of VOICES) {
      const info = voices[name];
      console.log("  voice " + name.padEnd(6) + (info && info.ok ? info.seconds + "s" : "（无，退回音效）"));
    }
    if (voiceCount === 0) {
      console.log("  ! 一条语音都没有，全部走音效兜底（这是允许的）");
    }

    // ---- 1c. 语音必须独占：连触发两个不同的 cue，只能剩一个 ----
    const overlapRaw = await run(
      "(async () => {" +
        "  const m = await import('./sound.mjs');" +
        "  m.configureSound({ muted: false, volume: 0.5, voice: true });" +
        "  m.preloadSounds();" +
        "  await new Promise((r) => setTimeout(r, 300));" +
        "  m.playCue('tap');" +
        "  m.playCue('tap');" + // 同一句还在念：不该重头再来
        "  const a = m.soundDebug();" +
        "  await new Promise((r) => setTimeout(r, 220));" +
        "  m.playCue('stomp');" +
        "  await new Promise((r) => setTimeout(r, 160));" + // 淡出 90ms 之后新台词才起播
        "  const b = m.soundDebug();" +
        "  await new Promise((r) => setTimeout(r, 220));" +
        "  m.playCue('tap');" +
        "  m.playCue('tap');" + // 同一 tick 连点两次：只应生效一次
        "  await new Promise((r) => setTimeout(r, 160));" +
        "  const c = m.soundDebug();" +
        "  m.stopAllSounds();" +
        "  await new Promise((r) => setTimeout(r, 160));" +
        "  return JSON.stringify({ a, b, c, after: m.soundDebug() });" +
        "})()"
    );
    const overlap = JSON.parse(overlapRaw);
    console.log(
      "  voice 独占：首句 " + overlap.a.activeVoiceCue +
        " → 换 " + overlap.b.activeVoiceCue +
        "（在播 " + overlap.b.activeVoiceCount + " 条，累计停过 " + overlap.b.voiceStops + " 次）"
    );
    if (overlap.a.voiceStarts !== 1) {
      console.log("FAIL 同一句正在播时不该重头再来（起播了 " + overlap.a.voiceStarts + " 次）");
      failed = true;
    }
    if (!(overlap.b.activeVoiceCount <= 1)) {
      console.log("FAIL 语音叠了 " + overlap.b.activeVoiceCount + " 条 —— 应该独占");
      failed = true;
    }
    if (!(overlap.b.voiceStops >= 1)) {
      console.log("FAIL 换 cue 时没有掐掉上一句");
      failed = true;
    }
    // 连点两次同一个 cue：第二次应该被去重，所以"起播"只该增加 1
    const extraStarts = overlap.c.voiceStarts - overlap.b.voiceStarts;
    console.log("  voice 连点去重：连点两次实际起播 " + extraStarts + " 次，当前 " + overlap.c.activeVoiceCue);
    if (extraStarts !== 1) {
      console.log("FAIL 连点两次应该只起播一次，实际 " + extraStarts + " 次");
      failed = true;
    }
    if (!(overlap.c.activeVoiceCount === 1)) {
      console.log("FAIL 连点后同时有 " + overlap.c.activeVoiceCount + " 条语音");
      failed = true;
    }
    if (!(overlap.after.activeVoiceCount === 0)) {
      console.log("FAIL stopAllSounds 之后还有声音在播");
      failed = true;
    }

    // ---- 1d. 真实动作链路：切换动作时台词要跟着换 ----
    const actionVoice = async (motion) => {
      await emit({ cmd: "play-action", motion });
      await sleep(420);
      return JSON.parse(await run("(async () => JSON.stringify((await import('./sound.mjs')).soundDebug()))()"));
    };
    const stompVoice = await actionVoice("stomp");
    const peaceVoice = await actionVoice("peace");
    await sleep(200);
    console.log(
      "  动作台词：stomp -> " + stompVoice.activeVoiceCue + " | peace -> " + peaceVoice.activeVoiceCue +
        "（累计停过 " + peaceVoice.voiceStops + " 次）"
    );
    if (stompVoice.activeVoiceCue !== "stomp") {
      console.log("FAIL 跺脚没播它自己的台词，实际 " + stompVoice.activeVoiceCue);
      failed = true;
    }
    if (peaceVoice.activeVoiceCue !== "peace") {
      console.log("FAIL 切到剪刀手后台词没跟着换，实际 " + peaceVoice.activeVoiceCue);
      failed = true;
    }
    if (!(peaceVoice.activeVoiceCount <= 1)) {
      console.log("FAIL 动作切换后同时有 " + peaceVoice.activeVoiceCount + " 条台词");
      failed = true;
    }
    await run("(async () => (await import('./sound.mjs')).stopAllSounds())()");

    // ---- 1e. 连点 5 次的真实链路：第 5 下只能出一句台词 ----
    // 间隔要大于双击判定 340ms、小于连点窗口 7s，才走的是"升级"而不是"双击"
    await run("(async () => (await import('./sound.mjs')).stopAllSounds())()");
    const tapStats = [];
    for (let i = 0; i < 5; i++) {
      await run("globalThis.__petDebug.tap()");
      await sleep(420);
      tapStats.push(
        JSON.parse(await run("(async () => JSON.stringify((await import('./sound.mjs')).soundDebug()))()"))
      );
    }
    const beforeStomp = tapStats[3];
    const afterStomp = tapStats[4];
    const stompStarts = afterStomp.voiceStarts - beforeStomp.voiceStarts;
    console.log(
      "  连点 5 次：第 4 下后 " + beforeStomp.activeVoiceCue + " → 第 5 下 " + afterStomp.activeVoiceCue +
        "（这次起播 " + stompStarts + " 次，同时 " + afterStomp.activeVoiceCount + " 条）"
    );
    if (afterStomp.activeVoiceCue !== "stomp") {
      console.log("FAIL 第 5 下应该是跺脚台词，实际 " + afterStomp.activeVoiceCue);
      failed = true;
    }
    if (stompStarts !== 1) {
      console.log("FAIL 第 5 下应该只起播 1 次，实际 " + stompStarts + " 次（叠音）");
      failed = true;
    }
    if (!(afterStomp.activeVoiceCount === 1)) {
      console.log("FAIL 第 5 下同时有 " + afterStomp.activeVoiceCount + " 条台词");
      failed = true;
    }
    await run("(async () => (await import('./sound.mjs')).stopAllSounds())()");

    // ---- 1f. 压测：疯狂触发不同的 cue，任何时刻"在响的语音节点"都只能有 1 个 ----
    const stressRaw = await run(
      "(async () => {" +
        "  const m = await import('./sound.mjs');" +
        "  m.configureSound({ muted: false, volume: 0.4, voice: true });" +
        "  const cues = ['tap','stomp','peace','touch','done','error'];" +
        "  let peak = 0;" +
        "  for (let i = 0; i < 24; i++) {" +
        "    m.playCue(cues[i % cues.length]);" +
        "    peak = Math.max(peak, m.soundDebug().liveVoiceNodes);" +
        "    await new Promise((r) => setTimeout(r, 37));" + // 比淡出 90ms 短：最坏情况，旧台词还在淡出
        "    peak = Math.max(peak, m.soundDebug().liveVoiceNodes);" +
        "  }" +
        "  await new Promise((r) => setTimeout(r, 120));" +
        "  const last = m.soundDebug();" +
        "  m.stopAllSounds();" +
        "  return JSON.stringify({ peak, last });" +
        "})()"
    );
    const stress = JSON.parse(stressRaw);
    console.log(
      "  压测：24 次快速换 cue，同时最多 " + stress.peak + " 条语音在响（最后 " + stress.last.activeVoiceCue + "）"
    );
    if (!(stress.peak <= 1)) {
      console.log("FAIL 压测出现 " + stress.peak + " 条语音同时响 —— 会叠音");
      failed = true;
    }

    // ---- 2. 视线跟随：喂方向，看头有没有转 ----
    const afterGaze = async (nx, ny) => {
      await emit({ cmd: "gaze", nx, ny });
      await sleep(700);
      return debug();
    };
    const right = await afterGaze(1, 0);
    const left = await afterGaze(-1, 0);
    const dy = right.head.y - left.head.y;
    console.log("  gaze 右 " + right.head.y.toFixed(3) + " / 左 " + left.head.y.toFixed(3) + " 差 " + dy.toFixed(3));
    if (!(dy > 0.05)) {
      console.log("FAIL 视线跟随没生效（左右差 " + dy.toFixed(3) + "，应 > 0.05）");
      failed = true;
    }
    const up = await afterGaze(0, 1);
    const down = await afterGaze(0, -1);
    const dx = down.head.x - up.head.x;
    console.log("  gaze 上 " + up.head.x.toFixed(3) + " / 下 " + down.head.x.toFixed(3) + " 差 " + dx.toFixed(3));
    if (!(dx > 0.02)) {
      console.log("FAIL 视线跟随上下没生效（差 " + dx.toFixed(3) + "）");
      failed = true;
    }

    // ---- 3. AI 状态驱动：喂状态，看表情有没有跟上 ----
    for (const [state, expect] of [["error", "angry"], ["done", "happy"], ["thinking", "omega"]]) {
      await emit({ cmd: "agent", state: "idle" });
      await sleep(300);
      const before = await debug();
      await emit({ cmd: "agent", state });
      await sleep(600);
      const after = await debug();
      const hit = after.emotion === expect;
      console.log("  agent " + state.padEnd(9) + before.emotion + " -> " + after.emotion + (hit ? "" : "  (!= " + expect + ")"));
      if (!hit) {
        console.log("FAIL 状态 " + state + " 应该切到 " + expect + "，实际 " + after.emotion);
        failed = true;
      }
    }

    // ---- 4. 设置窗口：新增控件都在、脚本不报错 ----
    const settingsWin = new BrowserWindow({
      width: 460,
      height: 800,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "qa-preload.js"),
        contextIsolation: true,
        offscreen: true,
      },
    });
    const settingsErrors = [];
    settingsWin.webContents.on("console-message", (e) => {
      if (e.level === "error") settingsErrors.push(e.message);
    });
    try {
      await settingsWin.loadFile(path.join(__dirname, "..", "renderer", "settings.html"));
      await sleep(700);
      const ids = ["scale", "opacity", "gaze", "autoStart", "soundMuted", "soundVolume", "agentCurl"];
      const present = JSON.parse(
        await settingsWin.webContents.executeJavaScript(
          "JSON.stringify(" + JSON.stringify(ids) + '.map((id) => Boolean(document.getElementById(id))))'
        )
      );
      const missing = ids.filter((_, i) => !present[i]);
      const scaleText = await settingsWin.webContents.executeJavaScript(
        "document.getElementById('scaleValue').textContent"
      );
      console.log("  settings 控件缺失 " + missing.length + " 个，缩放显示 " + scaleText);
      if (missing.length) {
        console.log("FAIL 设置窗口缺少控件：" + missing.join(", "));
        failed = true;
      }
      if (settingsErrors.length) {
        console.log("FAIL 设置窗口报错：" + settingsErrors.join(" | "));
        failed = true;
      }
    } finally {
      if (!settingsWin.isDestroyed()) settingsWin.destroy();
    }

    fs.mkdirSync(OUT, { recursive: true });
    const shot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, "companion.png"), shot.toPNG());
    console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    failed = true;
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(failed ? 1 : 0);
  }
});
