// 拍右手特写：验证 handFrame 的掌心法线方向（左右手符号）对不对。
// 用法: .\node_modules\electron\dist\electron.exe tools\qa-wrist.js
// 输出: tools/qa/wrist-<kind>.png
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const VARIANTS = [
  // 比心已下线（GESTURES 里没有 heart），所以不再跑它的 QA。
  // 想复活这一项：把 "heart" 加回来，并先把 heart 加回 GESTURES。
  ["R", "pinch"],
  ["R", "plusZ"],
  ["R", "shape:none"],
  ["R", "shape:fist"],
  ["R", "shape:peace"],
  ["R", "shape:point"],
  ["L", "shape:none"],
  ["L", "shape:fist"],
  ["L", "shape:peace"],
];

// 指尖到手腕的距离：伸直 ≈ 全长，弯曲后明显变短。
// 这是"手型到底对不对"唯一可靠的判据——渲染图里手指糊成一团，肉眼看不出。
function checkShapes(tips, side) {
  const problems = [];
  const rest = tips[side + ":none"]; // "none" = 不套手型 = 静止手型
  if (!rest) return ["缺少 " + side + " 的静止基准"];
  const ratio = (from, key) => (rest[key] ? from[key] / rest[key] : NaN);

  const fist = tips[side + ":fist"];
  for (const key of ["index", "middle", "ring", "pinky"]) {
    if (!(ratio(fist, key) < 0.85)) {
      problems.push(side + " 握拳时 " + key + " 没弯下去（" + ratio(fist, key).toFixed(2) + "）");
    }
  }
  const peace = tips[side + ":peace"];
  for (const key of ["index", "middle"]) {
    if (!(ratio(peace, key) > 0.95)) {
      problems.push(side + " 剪刀手的 " + key + " 不应该弯（" + ratio(peace, key).toFixed(2) + "）");
    }
  }
  for (const key of ["ring", "pinky"]) {
    if (!(ratio(peace, key) < 0.8)) {
      problems.push(side + " 剪刀手的 " + key + " 应该收起来（" + ratio(peace, key).toFixed(2) + "）");
    }
  }
  return problems;
}
const OUT = path.join(__dirname, "qa");

app.commandLine.appendSwitch("enable-gpu");

app.whenReady().then(async () => {
  let failed = false;
  try {
    const win = new BrowserWindow({
      width: 400,
      height: 400,
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, offscreen: true },
    });
    win.webContents.on("console-message", (e) => {
      if (e.level === "error") console.log("[r error] " + e.message);
    });
    await win.loadFile(path.join(__dirname, "..", "renderer", "wrist-qa.html"));
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      const title = await win.webContents.executeJavaScript("document.title");
      if (title === "wristqa-ready" || title === "wristqa-error") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const info = JSON.parse(await win.webContents.executeJavaScript("JSON.stringify(window.__wristQA)"));
    if (!info.ok) throw new Error("probe failed: " + info.error);
    console.log("frames:", JSON.stringify(info.frames));
    console.log("palmDepth:", JSON.stringify(info.palmDepth));
    console.log("fingerKeys:", JSON.stringify(info.fingerKeys));
    console.log("restTipGap:", info.restTipGap);

    const collected = {};
    fs.mkdirSync(OUT, { recursive: true });
    for (const [side, kind] of VARIANTS) {
      const changed = await win.webContents.executeJavaScript(
        "window.__wristQA.apply(" + JSON.stringify(kind) + ", " + JSON.stringify(side) + ")"
      );
      const raw = await win.webContents.executeJavaScript(
        "JSON.stringify(window.__wristQA.fingerTips())"
      );
      const all = JSON.parse(raw);
      if (kind.startsWith("heart")) {
        const heart = JSON.parse(changed);
        console.log("  heart " + JSON.stringify(heart));
        if (!(heart.indexGap < 0.15 && heart.thumbGap < 0.15)) {
          console.log("FAIL 双手比心的指尖没合上：" + JSON.stringify(heart));
          failed = true;
        }
        await new Promise((r) => setTimeout(r, 200));
        const shot = await win.webContents.capturePage();
        const file = "wrist-heart-" + heart.variant + ".png";
        fs.writeFileSync(path.join(OUT, file), shot.toPNG());
        console.log("saved " + file);
        continue;
      }
      if (kind.startsWith("pinch")) {
        const pinch = JSON.parse(changed);
        // 判定不看绝对值：这个骨架两根手指的弯曲平面不同，指尖最近只能到 ~0.08
        // （手长约 0.65，桌宠实际显示 380px 时约 3px，肉眼看就是碰上了）。
        // 所以按"相对静止时的两指间距"来判——捏上就没有理由超过 1/4。
        const restGap = Number(info.restTipGap) || 0;
        console.log(
          "  pinch " + JSON.stringify({ gap: pinch.gap, ratio: pinch.ratio, restGap: +restGap.toFixed(3) })
        );
        if (restGap > 0 && pinch.gap > restGap * 0.25) {
          console.log("FAIL 指尖间距 " + pinch.gap + " 相对静止间距 " + restGap.toFixed(3) + " 收得不够");
          failed = true;
        }
        await new Promise((r) => setTimeout(r, 200));
        const shot = await win.webContents.capturePage();
        fs.writeFileSync(path.join(OUT, "wrist-" + side + "-pinch.png"), shot.toPNG());
        console.log("saved wrist-" + side + "-pinch.png");
        continue;
      }
      const label = kind.startsWith("shape:") ? kind.slice(6) : null;
      if (label) {
        collected[side + ":" + label] = all[side];
        console.log("  " + side + " " + label + " tips=" + JSON.stringify(all[side]));
      } else {
        console.log("  " + side + " " + kind + " changed=" + changed);
      }
      await new Promise((r) => setTimeout(r, 200));
      const image = await win.webContents.capturePage();
      const file = path.join(OUT, "wrist-" + side + "-" + kind + ".png");
      fs.writeFileSync(file, image.toPNG());
      console.log("saved", path.basename(file));
    }
    const problems = [...checkShapes(collected, "R"), ...checkShapes(collected, "L")];
    if (problems.length) {
      for (const p of problems) console.log("FAIL " + p);
      failed = true;
    }
    console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
    win.destroy();
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    failed = true;
  } finally {
    app.exit(failed ? 1 : 0);
  }
});