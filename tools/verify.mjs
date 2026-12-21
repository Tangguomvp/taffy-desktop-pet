// 一条命令跑完全部检查：npm run verify
//
// 每个 QA 失败会**重试一次**。原因：这些脚本要连续开 Electron 窗口，
// 在机器忙的时候偶尔会有一次假失败（窗口/模型加载卡住）。
// 但重试只针对 QA —— 单元测试是确定性的，失败就是失败，不重试。
// 两次都挂才算真失败，并且会明确报出是哪一步。

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
// .mjs 里没有 require，要用 createRequire；这样能拿到 electron 可执行文件的路径
const require = createRequire(import.meta.url);
const electron = require("electron");

const tests = fs
  .readdirSync(path.join(ROOT, "tests"))
  .filter((f) => f.endsWith(".test.mjs"))
  .map((f) => path.join("tests", f))
  .sort();

const STEPS = [
  { name: "unit test", cmd: process.execPath, args: ["--test", ...tests], retries: 0 },
  { name: "qa:fade", cmd: electron, args: ["tools/qa-fade.js"], retries: 1 },
  { name: "qa:wrist", cmd: electron, args: ["tools/qa-wrist.js"], retries: 1 },
  { name: "qa:idle", cmd: electron, args: ["tools/qa-idle.js"], retries: 1 },
  { name: "qa:sleep", cmd: electron, args: ["tools/qa-sleep.js"], retries: 1 },
  { name: "qa:rig", cmd: electron, args: ["tools/qa-rig.js"], retries: 1 },
  { name: "qa:wardrobe", cmd: electron, args: ["tools/qa-wardrobe.js"], retries: 1 },
  { name: "qa:companion", cmd: electron, args: ["tools/qa-companion.js"], retries: 1 },
  { name: "qa:play", cmd: electron, args: ["tools/qa-play.cjs"], retries: 1 },
  { name: "qa:games", cmd: electron, args: ["tools/qa-games.cjs"], retries: 1 },
  { name: "qa:affection", cmd: electron, args: ["tools/qa-affection.cjs"], retries: 1 },
  { name: "qa:cling", cmd: electron, args: ["tools/qa-cling.cjs"], retries: 1 },
  { name: "qa:company", cmd: electron, args: ["tools/qa-company.cjs"], retries: 1 },
  { name: "qa:company-settings", cmd: process.execPath, args: ["tools/qa-company-settings.cjs"], retries: 1 },
  { name: "qa:company-window", cmd: electron, args: ["tools/qa-company-window.cjs"], retries: 1 },
  { name: "qa:day", cmd: electron, args: ["tools/qa-day.cjs"], retries: 1 },
  { name: "qa:day-settings", cmd: process.execPath, args: ["tools/qa-day-settings.cjs"], retries: 1 },
  { name: "qa:settings-ux", cmd: process.execPath, args: ["tools/qa-settings-ux.cjs"], retries: 1 },
  { name: "qa:quick-menu", cmd: process.execPath, args: ["tools/qa-quick-menu.cjs"], retries: 1 },
  { name: "qa:loader", cmd: process.execPath, args: ["tools/qa-loader.cjs"], retries: 1 },
];

function runOnce(step) {
  const result = spawnSync(step.cmd, step.args, {
    cwd: ROOT,
    stdio: "pipe",
    encoding: "utf8",
  });
  const out = ((result.stdout || "") + (result.stderr || "")).trim();
  return { code: result.status == null ? 1 : result.status, out };
}

const failures = [];
for (const step of STEPS) {
  let attempt = 0;
  let last = { code: 1, out: "" };
  while (attempt <= step.retries) {
    attempt += 1;
    last = runOnce(step);
    if (last.code === 0) break;
    if (attempt <= step.retries) {
      console.log(`  ! ${step.name} 第一次失败，重试…`);
    }
  }
  if (last.code === 0) {
    console.log(`✔ ${step.name}` + (attempt > 1 ? `（第 ${attempt} 次通过）` : ""));
  } else {
    console.log(`✖ ${step.name} 失败`);
    // 只打最后的摘要行，别把整屏日志倒出来
    const tail = last.out.split("\n").filter((l) => l.trim()).slice(-12);
    for (const line of tail) console.log("    " + line);
    failures.push(step.name);
  }
}

console.log("");
if (failures.length) {
  console.log("失败：" + failures.join("、"));
  process.exit(1);
}
console.log("全部通过（" + STEPS.length + " 步）");
