// 打一下本地 AI 状态接口，确认它活着。
// 用法: node tools/ping-agent.js            （读 %APPDATA%/taffy-desk-pet/agent.json）
//       node tools/ping-agent.js coding     （发一个状态）
//
// 为什么要有这个：主进程是 GUI 进程，Windows 上看不到它的 console，
// 所以"接口到底起没起来"只能靠实际打一下。
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

function readInfo() {
  const candidates = [
    path.join(process.env.APPDATA || "", "TaffyDeskPet", "agent.json"),
    path.join(process.env.APPDATA || "", "taffy-desk-pet", "agent.json"),
  ];
  for (const file of candidates) {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {}
  }
  return null;
}

const request = (info, { method, path: p, body }) =>
  new Promise((resolve) => {
    const payload = body == null ? null : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port: info.port,
        path: p,
        method,
        headers: {
          ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
          ...(info.token && method === "POST" ? { "x-pet-token": info.token } : {}),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve(res.statusCode + " " + text));
      }
    );
    req.on("error", (error) => resolve("ERR " + error.message));
    if (payload) req.write(payload);
    req.end();
  });

(async () => {
  const info = readInfo();
  if (!info) {
    console.log("没找到 agent.json —— 桌宠可能没在跑，或者接口没起来。");
    process.exitCode = 1;
    return;
  }
  console.log("端口 " + info.port + "  token " + info.token);
  console.log("health  " + (await request(info, { method: "GET", path: "/health" })));
  const state = process.argv[2];
  if (state) {
    console.log("status  " + (await request(info, { method: "POST", path: "/status", body: { state } })));
  }
})();
