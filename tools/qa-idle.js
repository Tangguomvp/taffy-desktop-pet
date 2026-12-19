// 待机微动作的截图验收：逐个强制播放，取中段帧。
// 用法: .\node_modules\electron\dist\electron.exe tools\qa-idle.js
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const IDS = ["weightShift", "shrug", "lean", "hairTuck", "listen", "toeTap", "hum"];
const OUT = path.join(__dirname, "qa");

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
  try {
    win.webContents.setFrameRate(60);
    win.webContents.on("console-message", (e) => {
      if (e.level === "error") console.log("[r error] " + e.message);
    });
    await win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      const ready = await win.webContents.executeJavaScript(
        "Boolean(document.getElementById('loader')?.hidden && globalThis.__petDebug?.forceIdle)"
      );
      if (ready) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    fs.mkdirSync(OUT, { recursive: true });
    for (const id of IDS) {
      const ok = await win.webContents.executeJavaScript(
        "globalThis.__petDebug.forceIdle(" + JSON.stringify(id) + ")"
      );
      if (!ok) {
        console.log("FAIL 无法启动待机微动作 " + id);
        failed = true;
        continue;
      }
      // 等到动作中段
      await new Promise((r) => setTimeout(r, 1500));
      const state = JSON.parse(
        await win.webContents.executeJavaScript("JSON.stringify(window.__petDebug())")
      );
      console.log("  " + id + " → idle=" + state.idle + " emotion=" + state.emotion);
      const shot = await win.webContents.capturePage();
      const file = path.join(OUT, "idle-" + id + ".png");
      fs.writeFileSync(file, shot.toPNG());
      console.log("saved idle-" + id + ".png");
      // 等它播完再放下一个
      await new Promise((r) => setTimeout(r, 2600));
    }
    console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    failed = true;
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(failed ? 1 : 0);
  }
});
