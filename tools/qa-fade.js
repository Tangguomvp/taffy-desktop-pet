// 打断动作时会不会"啪"地跳一下：在隐藏窗口里跑真实渲染层，逐帧读骨骼旋转。
// 用法: .\node_modules\electron\dist\electron.exe tools\qa-fade.js
//
// 判据（逐帧、直接量角度，不看截图）：
//   1. 打断那一刻 actionFade 必须真的捕获到旧动作（否则就是没接上）
//   2. 被打断动作的"总行程" gap 与"单帧最大位移" perFrame：
//      硬切 = gap 全在 1 帧里发生；淡出 = gap 摊到 ~11 帧里。
//      这里要求 perFrame 不超过 gap 的 25%（0.18s 淡出理论值约 14%）。
const { app, BrowserWindow } = require("electron");
const path = require("path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(150);
  }
  throw new Error("timeout: " + label);
}

// 在页面里用 rAF 采一窗样本；窗内由外面触发一次打断
const COLLECT_MS = 1400;
const CLICK_AT_MS = 600;
const COLLECT = `(async () => {
  const samples = [];
  const t0 = performance.now();
  return new Promise((resolve) => {
    const step = () => {
      const d = globalThis.__petDebug ? globalThis.__petDebug() : null;
      samples.push({
        t: performance.now() - t0,
        armR: d && d.armR,
        elbowR: d && d.elbowR,
        head: d && d.head,
        gesture: d && d.gesture,
        action: d && d.action,
        fades: (d && d.fades) || [],
      });
      if (performance.now() - t0 >= ${COLLECT_MS}) resolve(samples);
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
})()`;

const parts = (s) => {
  const out = [];
  for (const key of ["armR", "elbowR", "head"]) {
    const v = s && s[key];
    if (v) out.push(v.x, v.y, v.z);
  }
  return out;
};
const frameDelta = (a, b) => {
  const pa = parts(a);
  const pb = parts(b);
  if (pa.length !== pb.length || pa.length === 0) return 0;
  let m = 0;
  for (let i = 0; i < pa.length; i++) m = Math.max(m, Math.abs(pb[i] - pa[i]));
  return m;
};

function analyse(samples, expected) {
  const switchAt = samples.findIndex((s) => s.fades && s.fades.length > 0);
  const result = { switchAt, ok: true, notes: [] };
  if (switchAt < 2) {
    result.ok = false;
    result.notes.push("打断时 actionFade 没有捕获到任何残留（淡出层没接上）");
    return result;
  }
  const fade = samples[switchAt].fades[0];
  result.captured = { slot: fade.slot, spec: fade.spec };
  if (expected) {
    if (!fade.slot || fade.slot !== expected.slot) {
      result.ok = false;
      result.notes.push("残留落在槽 " + fade.slot + "，应为 " + expected.slot);
    }
    // 转圈/跺脚没有手位 IK，spec 本来就是 null，只查槽位
    if (expected.name && (!fade.spec || fade.spec.name !== expected.name)) {
      result.ok = false;
      result.notes.push("残留记录的动作不对：" + JSON.stringify(fade.spec) + "，应为 " + expected.name);
    }
  }
  result.capturedWeight = Number(fade.weight.toFixed(3));

  // 残留消失那一帧
  const fadeEndAt = samples.findIndex((s, i) => i > switchAt && (!s.fades || s.fades.length === 0));
  result.fadeFrames = fadeEndAt < 0 ? samples.length - switchAt : fadeEndAt - switchAt;

  // 稳态基线：打断前几帧
  const steadyDeltas = [];
  for (let i = 2; i < switchAt; i++) steadyDeltas.push(frameDelta(samples[i - 1], samples[i]));
  result.steadyMax = steadyDeltas.length ? Math.max(...steadyDeltas) : 0;

  // 打断处的单帧位移
  const switchDeltas = [];
  for (let i = switchAt; i < Math.min(samples.length, switchAt + 4); i++) {
    switchDeltas.push(frameDelta(samples[i - 1], samples[i]));
  }
  result.switchMax = Math.max(...switchDeltas);

  // 整个过渡的总行程（= 如果不淡出，会在 1 帧里走完的距离）
  const before = samples[switchAt - 1];
  const afterIdx = fadeEndAt < 0 ? samples.length - 1 : Math.min(samples.length - 1, fadeEndAt + 2);
  result.gap = frameDelta(before, samples[afterIdx]);

  const threshold = Math.max(0.02, result.gap * 0.25);
  result.threshold = Number(threshold.toFixed(4));
  result.perFrame = Number(result.switchMax.toFixed(4));
  result.gapValue = Number(result.gap.toFixed(4));
  if (result.switchMax > threshold) {
    result.ok = false;
    result.notes.push(
      "打断帧位移 " + result.switchMax.toFixed(4) + " 超过阈值 " + threshold.toFixed(4) +
      "（总行程 " + result.gap.toFixed(4) + "，硬切会是一帧走完）"
    );
  }
  // 残留必须在一段可见时间里衰减掉，而不是一帧消失
  if (result.fadeFrames < 4) {
    result.ok = false;
    result.notes.push("残留只持续了 " + result.fadeFrames + " 帧，淡出没起作用");
  }
  return result;
}

app.whenReady().then(async () => {
  let win;
  let failed = false;
  try {
    win = new BrowserWindow({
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
    win.webContents.setFrameRate(60);
    win.webContents.on("console-message", (event) => {
      if (event.level === "error") console.log("[renderer error] " + event.message);
    });
    await win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
    await waitFor(
      () => win.webContents.executeJavaScript(
        "Boolean(document.getElementById('loader') && document.getElementById('loader').hidden && globalThis.__petDebug)"
      ),
      90000,
      "model load"
    );

    const click = (id) =>
      win.webContents.executeJavaScript(
        `document.querySelector('#actionMenu button[data-motion=${JSON.stringify(id)}]').click()`
      );

    async function scenario(label, first, waitMs, second, expectedSpec) {
      await click(first);
      await sleep(waitMs);
      const collecting = win.webContents.executeJavaScript(COLLECT);
      await sleep(CLICK_AT_MS);
      await click(second);
      const samples = await collecting;
      const result = analyse(samples, expectedSpec);
      result.scene = label;
      result.samples = samples.length;
      if (!result.ok) failed = true;
      console.log(JSON.stringify(result));
      await sleep(2500);
      return result;
    }

    // 每个场景都等上一个动作彻底结束，免得被互斥拦住
    await scenario("dance(双手叉腰) → wave", "dance", 1800, "wave", { slot: "body", name: "dance" });
    await scenario("wave(手举脸侧) → dance", "wave", 1100, "dance", { slot: "gesture", name: "wave" });
    await scenario("bow(前折中段) → tilt", "bow", 900, "tilt", { slot: "body", name: "bow" });
    await scenario("spin(张臂转圈) → nod", "spin", 500, "nod", { slot: "spin", name: null });
    await scenario("tilt(歪头) → wave", "tilt", 1000, "wave", { slot: "body", name: "tilt" });

    console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    failed = true;
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(failed ? 1 : 0);
  }
});