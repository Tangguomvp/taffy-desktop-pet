// 自检：直接开一局，把"你机器上实际加载的代码做了什么"打出来。
// 用法: npm run doctor
//
// 存在意义：声音叠不叠这种问题，光看代码容易各说各话。
// 这里读的是**你本地实际加载的渲染层代码**——构建戳对不上就说明跑的是旧代码。

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const electron = require("electron");

const script = path.join(ROOT, "tools", "_doctor-run.cjs");
const child = spawn(electron, [script, ...process.argv.slice(2)], { cwd: ROOT, stdio: "inherit" });
child.on("exit", (code) => process.exit(code == null ? 1 : code));
