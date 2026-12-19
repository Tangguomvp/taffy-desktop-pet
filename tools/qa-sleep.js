// 打瞌睡 / 睡觉的端到端验收：在真实的 Electron 渲染进程里伪造"多久没理我"，
// 检查真实跑起来的这一帧里——状态、姿态权重、真正写进 morph 的眼皮权重——
// 是不是都按设计走，并且截图留档。
//
// 关键：断言读的是 window.__petDebug() 里的真实值，不是重新算一遍公式。
// 所以把 pet.js 里 updateSleep 的调用删掉、把眼皮那段删掉，这里都会红。
//
// 用法: .\node_modules\electron\dist\electron.exe tools\qa-sleep.js
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "qa");
const DROWSY_MS = 3 * 60 * 1000;
const ASLEEP_MS = 6 * 60 * 1000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let failed = false;
  const check = (ok, msg) => {
    console.log((ok ? "  ok   " : "  FAIL ") + msg);
    if (!ok) failed = true;
    return ok;
  };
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
  try {
    win.webContents.setFrameRate(60);
    win.webContents.on("console-message", (e) => {
      if (e.level === "error") console.log("[r error] " + e.message);
    });
    await win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < 90000) {
      ready = await win.webContents.executeJavaScript(
        "Boolean(document.getElementById('loader')?.hidden && globalThis.__petDebug?.setIdleMs)"
      );
      if (ready) break;
      await wait(200);
    }
    if (!check(ready, "渲染进程就绪（__petDebug.setIdleMs 存在）")) throw new Error("not ready");

    const snap = async () =>
      JSON.parse(await win.webContents.executeJavaScript("JSON.stringify(window.__petDebug())"));
    const setIdleMs = (ms) =>
      win.webContents.executeJavaScript("globalThis.__petDebug.setIdleMs(" + JSON.stringify(ms) + ")");
    // 等某个条件成立，最多等 timeout 毫秒
    const until = async (fn, timeout) => {
      const start = Date.now();
      let last = null;
      while (Date.now() - start < timeout) {
        last = await snap();
        if (fn(last)) return last;
        await wait(120);
      }
      return last;
    };
    fs.mkdirSync(OUT, { recursive: true });
    const shoot = async (name) => {
      const shot = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, "sleep-" + name + ".png"), shot.toPNG());
      console.log("  saved sleep-" + name + ".png");
    };

    // ---- 1. 醒着（刚互动过） ---------------------------------------------
    await setIdleMs(0);
    const awake = await until((s) => s.sleep.blend === 0, 4000);
    check(awake.sleep.stage === "awake", "刚互动完是 awake（实际 " + awake.sleep.stage + "）");
    check(awake.sleep.blend === 0, "醒着时权重精确为 0（实际 " + awake.sleep.blend + "）");
    check(awake.sleep.eyesShut === 0, "醒着时眼皮不该闭");
    check(awake.sleep.blink < 0.02, "醒着且没在眨眼时 blink 权重应该接近 0（实际 " + awake.sleep.blink + "）");
    check(
      Math.abs(awake.rest.headX) < 0.06,
      "醒着时头是正的：待机曲线的 headX " + awake.rest.headX.toFixed(3)
    );
    await shoot("awake");

    // ---- 2. 第 3 分钟：打瞌睡 --------------------------------------------
    await setIdleMs(DROWSY_MS);
    // 犯困的收敛是慢的（tau=5s，95% 约 15 秒）——这是设计，不是抖动；
    // 所以这里等够时间再看它是不是真的收敛到了 0.55。
    const drowsy = await until((s) => s.sleep.stage === "drowsy" && s.sleep.blend > 0.54, 30000);
    check(drowsy.sleep.stage === "drowsy", "3 分钟不理 → drowsy（实际 " + drowsy.sleep.stage + "）");
    check(
      Math.abs(drowsy.sleep.blend - 0.55) < 0.06,
      "犯困的权重收敛到 0.55（实际 " + drowsy.sleep.blend.toFixed(3) + "）"
    );
    check(
      drowsy.sleep.eyesShut > 0.3 && drowsy.sleep.eyesShut < 0.6,
      "犯困时眼皮半阖（实际 " + drowsy.sleep.eyesShut.toFixed(3) + "）"
    );
    check(
      drowsy.sleep.blink > 0.3,
      "眼皮权重真的写进了 morph（实际 " + drowsy.sleep.blink.toFixed(3) + "）"
    );
    await shoot("drowsy");

    // 状态在 3 分钟线上是"跳"上去的，但权重不能跟着跳 —— 连续两次采样的差要小
    const a = await snap();
    await wait(200);
    const b = await snap();
    check(Math.abs(b.sleep.blend - a.sleep.blend) < 0.1, "200ms 内权重变化平缓（不跳变）");

    // ---- 3. 第 6 分钟：睡着 ----------------------------------------------
    await setIdleMs(ASLEEP_MS);
    const asleep = await until((s) => s.sleep.blend > 0.98, 25000);
    check(asleep.sleep.stage === "asleep", "6 分钟不理 → asleep（实际 " + asleep.sleep.stage + "）");
    check(asleep.sleep.blend > 0.98, "睡着的权重收敛到 1（实际 " + asleep.sleep.blend.toFixed(3) + "）");
    check(
      asleep.sleep.blink > 0.9,
      "睡着时眼睛是闭着的：morph 权重 " + asleep.sleep.blink.toFixed(3)
    );
    check(
      Math.abs(asleep.sleep.blink - asleep.sleep.eyesShut) < 0.12,
      "写进 morph 的眼皮权重和设计值一致（" + asleep.sleep.blink.toFixed(3) + " vs " + asleep.sleep.eyesShut.toFixed(3) + "）"
    );
    await shoot("asleep");

    // 睡着时头要低下去（和醒着的静息姿态比），不能还是抬着头
    check(asleep.head && asleep.head.x > 0.1, "睡着时头低下去（head.x " + (asleep.head && asleep.head.x.toFixed(3)) + "）");
    // 低头是"睡意曲线真的混进了这一帧"，不只是表情姿势——直接看待机/睡意混合后的通道
    check(
      asleep.rest.headX > 0.11 && asleep.rest.headX < 0.25,
      "睡意姿态曲线接管了 headX（实际 " + asleep.rest.headX.toFixed(3) + "，待机是 ±0.018）"
    );

    // ---- 3b. 睡着时不许偷偷换小表情 --------------------------------------
    // 从犯困开始一共要观察 55 秒，比随机小表情的周期（12~28 秒）长，
    // 所以"门没关"一定会被这条逮住（microCount 会涨）。
    check(asleep.micro === drowsy.micro, "犯困到睡着之间没有偷偷换小表情（" + drowsy.micro + " → " + asleep.micro + "）");

    // ---- 3c. 睡着时不追光标 ----------------------------------------------
    // 闭着眼睛还跟着鼠标转头是最出戏的一种；但"不转头"和"根本没接到视线数据"
    // 长得一样，所以醒着时必须能转，睡着时必须不转，两条一起才算证明。
    const lookHead = async (nx) => {
      await win.webContents.executeJavaScript(
        "__qaEmitTray({ cmd: 'gaze', nx: " + nx + ", ny: 0 })"
      );
      await wait(700);
      return (await snap()).head.y;
    };
    const napBefore = (await snap()).head.y;
    const napAfter = await lookHead(1);
    check(
      Math.abs(napAfter - napBefore) < 0.03,
      "睡着时盯着屏幕边上也不转头（Δ" + (napAfter - napBefore).toFixed(3) + "）"
    );

    // ---- 4. 睡着时不许插播待机微动作 ------------------------------------
    // 待机微动作原本 12~21 秒就会来一发；睡满 25 秒都没出现才算过。
    let idleSeen = null;
    const napStart = Date.now();
    while (Date.now() - napStart < 25000) {
      const s = await snap();
      if (s.idle) {
        idleSeen = s.idle;
        break;
      }
      if (s.sleep.blend < 0.9) {
        check(false, "睡着的过程被意外打断（blend 掉到 " + s.sleep.blend.toFixed(2) + "）");
        break;
      }
      await wait(300);
    }
    check(idleSeen === null, "睡着的 25 秒里没有插播待机微动作" + (idleSeen ? "（却播了 " + idleSeen + "）" : ""));

    // ---- 5. 点一下要醒，而且是慢慢睁眼 ----------------------------------
    await setIdleMs(0);
    await win.webContents.executeJavaScript("globalThis.__petDebug.tap()");
    const waking = await until((s) => s.sleep.blend < 0.5, 3000);
    check(waking.sleep.stage === "awake", "被点一下立刻回到 awake（实际 " + waking.sleep.stage + "）");
    check(waking.sleep.blend < 0.5, "半秒级就醒了一半以上（实际 " + waking.sleep.blend.toFixed(3) + "）");
    await shoot("waking");

    const fully = await until((s) => s.sleep.blend === 0 && s.sleep.blink < 0.05, 6000);
    check(fully.sleep.blend === 0, "几秒内完全清醒（实际 " + fully.sleep.blend + "）");
    check(fully.sleep.blink < 0.05, "眼睛睁开了（morph 权重 " + fully.sleep.blink.toFixed(3) + "）");

    // 醒着的时候视线跟随必须真的还在工作（否则上面"睡着不转头"是空断言）。
    // 要来回晃一次：刚才睡着时已经让光标停在右边了，再往右推是看不出变化的。
    await lookHead(-1);
    const awakeBefore = (await snap()).head.y;
    const awakeAfter = await lookHead(1);
    check(
      Math.abs(awakeAfter - awakeBefore) > 0.2,
      "醒着的时候转头看光标（Δ" + (awakeAfter - awakeBefore).toFixed(3) + "）"
    );
    await win.webContents.executeJavaScript("__qaEmitTray({ cmd: 'gaze', nx: 0, ny: 0 })");

    // 醒了之后待机微动作要能回来（别把开关焊死在关）
    const rearmed = await win.webContents.executeJavaScript(
      "Boolean(globalThis.__petDebug.forceIdle('shrug'))"
    );
    check(rearmed === true, "醒来后待机微动作可以重新启动");

    // ---- 6. AI 状态也算一次互动 -----------------------------------------
    // 撤掉伪造的空闲时长、回到真实时钟：这时候距离上一次真实互动已经一分多钟，
    // 如果 AI 状态没有刷新 lastInteract，idleMs 就会停在一分多钟上一动不动。
    await setIdleMs(null);
    await win.webContents.executeJavaScript("__qaEmitTray({ cmd: 'agent', state: 'done' })");
    await wait(700);
    const afterAgent = await snap();
    check(
      afterAgent.sleep.idleMs < 2000,
      "AI 状态算一次互动，空闲计时归零（实际 " + Math.round(afterAgent.sleep.idleMs) + "ms）"
    );

    console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    failed = true;
    console.log("RESULT: FAIL");
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(failed ? 1 : 0);
  }
});
