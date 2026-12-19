// 换装一致性检查：把每个模型的骨架过一遍"手部功能需要哪些骨"。
// 用法: .\node_modules\electron\dist\electron.exe tools\qa-rig.js
//
// 为什么需要：腕部朝向 / 手指形状 / 手指 IK 全靠按名字找骨。名字对不上时不会报错，
// 只是"手不动"——静默失效。这个脚本让它在换装时立刻暴露出来。
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const MODELS = [
  ["1883（默认）", "../models/taffy1883/taffy.pmx"],
  ["女仆 maid", "../models/pmx/maid/taffy.pmx"],
  ["护士 nurse", "../models/pmx/nurse/taffy.pmx"],
  ["出游 outing", "../models/pmx/outing/taffy.pmx"],
  ["圣诞 xmas", "../models/pmx/xmas/taffy.pmx"],
];

function describe(report) {
  if (report.ok) return "OK";
  return report.problems.join("; ");
}

app.whenReady().then(async () => {
  let failed = false;
  const win = new BrowserWindow({
    width: 400,
    height: 400,
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, offscreen: true },
  });
  win.webContents.on("console-message", (e) => {
    if (e.level === "error") console.log("[r error] " + e.message);
  });
  try {
    const rows = [];
    for (const [label, rel] of MODELS) {
      const file = path.join(__dirname, "..", "renderer", "rig-probe.html");
      await win.loadFile(file, { query: { pmx: rel } });
      const t0 = Date.now();
      while (Date.now() - t0 < 90000) {
        const title = await win.webContents.executeJavaScript("document.title");
        if (title === "rig-ready" || title === "rig-error") break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const info = JSON.parse(await win.webContents.executeJavaScript("JSON.stringify(window.__rig)"));
      if (!info.ok) {
        console.log("FAIL " + label + " 加载失败：" + info.error);
        failed = true;
        continue;
      }
      const report = info.report;
      const morph = info.morphReport;
      const tex = info.textures;
      const mat = info.materialParams;
      if (process.env.RIG_DEBUG) console.log("  sample:", JSON.stringify(info.materialSample));
      const loadErr = info.loadErrors;
      const hair = info.names.filter((n) => /^(M-)?Hair/i.test(n)).length;
      rows.push({
        label,
        bones: info.count,
        ok: report.ok && morph.ok && tex.ok && loadErr.ok && mat.ok,
      });
      console.log(
        label.padEnd(14) +
          " 骨 " + String(info.count).padStart(3) +
          "  核心 " + (report.core.ok ? "OK" : "缺骨") +
          "  手部 " + (report.hand.ok ? "OK" : "缺骨") +
          "  morph " + String(info.morphs.length).padStart(3) +
          " " + (morph.ok ? "OK" : "缺") +
          "  贴图 " + String(tex.textured).padStart(2) + "/" + String(tex.total).padStart(2) +
          " " + (tex.ok && loadErr.ok ? "OK" : "坏") +
          (mat.invisible.length ? " 隐形 " + mat.invisible.length : "") +
          "  头发 " + String(hair).padStart(3) +
          (report.warnings.length ? "  次要缺 " + report.warnings.length : "")
      );
      for (const warning of report.warnings) console.log("      · " + warning);
      if (!report.ok) {
        for (const problem of report.problems) console.log("      × " + problem);
        failed = true;
      }
      if (!morph.ok) {
        for (const problem of morph.missingCritical) console.log("      × 表情 " + problem);
        failed = true;
      }
      for (const group of morph.missingOptional) console.log("      · 表情 " + group);
      if (!mat.ok) {
        for (const name of mat.unreadable) console.log("      × 材质参数不可用：" + name);
        failed = true;
      }
      for (const name of mat.invisible) console.log("      · 材质可能看不见：" + name);
      if (!tex.ok) {
        for (const name of tex.broken) console.log("      × 贴图没加载出来：" + name);
        failed = true;
      }
      if (!loadErr.ok) {
        for (const url of loadErr.failed) console.log("      × 贴图请求失败：" + url);
        failed = true;
      }
      if (tex.untextured.length) {
        console.log("      · 无贴图材质 " + tex.untextured.length + " 个（纯色材质，正常）");
      }
      if (hair === 0) {
        console.log("      ! 没有头发骨，次级运动不会生效（只是观感，不算失败）");
      }
    }
    console.log("");
    console.log("模型数 " + rows.length + "，全部通过：" + (!failed ? "是" : "否"));
    console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    failed = true;
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(failed ? 1 : 0);
  }
});
