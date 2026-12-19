// node node_modules/electron/cli.js tools/wardrobe-reel.cjs
// 离屏逐帧导出，直接把帧送给 FFmpeg，不写数百个临时文件。
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const out = path.join(__dirname, "demo");
fs.mkdirSync(out, { recursive: true });
const prefix = process.argv.includes("--hearts") ? "hearts" : process.argv.includes("--hands") ? "hands" :
  process.argv.includes("--actions") ? "actions-expanded" : "wardrobe";
const log = fs.openSync(path.join(out, prefix + ".log"), "w");
const write = message => fs.writeSync(log, message + "\n");

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { partition: "reel", backgroundThrottling: false } });
  const js = code => win.webContents.executeJavaScript(code);
  await win.loadFile(path.join(__dirname, "wardrobe-reel.html"), { query: { mode: prefix } });
  const count = await js("prepare()");
  fs.writeFileSync(path.join(out, prefix + ".png"), Buffer.from(await js("frame(0,true)"), "base64"));
  const ff = spawn("ffmpeg", [
    "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg", "-i", "-",
    "-vcodec", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    path.join(out, prefix + ".mp4"),
  ], { windowsHide: true, stdio: ["pipe", log, log] });
  const done = once(ff, "close");
  let problem;
  done.catch(error => { problem = error; });
  ff.stdin.on("error", error => { problem = error; });
  try {
    for (let i = 0; i < count; i++) {
      if (i % 30 === 0) write(i + " / " + count);
      const frame = Buffer.from(await js("frame(" + i + ")"), "base64");
      if (problem) throw problem;
      if (!ff.stdin.write(frame)) await once(ff.stdin, "drain");
    }
  } finally {
    ff.stdin.end();
  }
  const [code] = await done;
  if (code !== 0 || problem) throw problem || Error("FFmpeg " + code);
  write("Done " + count);
  win.destroy();
  app.exit(0);
}).catch(e => {
  write(e.stack || e);
  app.exit(1);
});
