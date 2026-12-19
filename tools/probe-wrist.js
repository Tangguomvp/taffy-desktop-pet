// 量 PMX 的手臂/手部骨骼帧（静止姿态），用于实现腕部朝向控制。
// 用法: .\node_modules\electron\dist\electron.exe tools\probe-wrist.js
// 输出: tools/probe-wrist.json
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

app.commandLine.appendSwitch("enable-gpu");

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 400,
    height: 400,
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, offscreen: true },
  });
  win.webContents.on("console-message", (event) => console.log("[r " + event.level + "] " + event.message));
  await win.loadFile(path.join(__dirname, "..", "renderer", "wrist-probe.html"));
  const startedAt = Date.now();
  while (Date.now() - startedAt < 90000) {
    const title = await win.webContents.executeJavaScript("document.title");
    if (title === "wrist-ready" || title === "wrist-error") break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const data = await win.webContents.executeJavaScript("JSON.stringify(window.__wrist)");
  const out = path.join(__dirname, "probe-wrist.json");
  fs.writeFileSync(out, JSON.stringify(JSON.parse(data), null, 1));
  console.log("wrote", out);
  win.destroy();
  app.quit();
});
