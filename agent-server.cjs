// AI 状态接口：本机 HTTP 端点，主进程 require 它，node --test 也能直接测。
//
// 安全上只做两件事，但两件都不能省：
//   1. 只监听 127.0.0.1（外部机器连不上）
//   2. 必须带 token —— 浏览器里的任意网页都能往 localhost 发 POST，
//      没有 token 就等于随便哪个页面都能指挥桌宠。

const http = require("node:http");

const DEFAULT_PORT = 27430;
const MAX_BODY = 4096;

function createAgentServer({ token, onStatus, port = DEFAULT_PORT, maxAttempts = 6, host = "127.0.0.1" }) {
  if (!token) throw new Error("agent server 需要一个 token");

  const handler = (req, res) => {
    const json = (code, payload) => {
      res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(payload));
    };
    const remote = (req.socket && req.socket.remoteAddress) || "";
    const isLocal =
      remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1" || remote.startsWith("::ffff:127.");
    if (!isLocal) return json(403, { ok: false, error: "local-only" });

    if (req.method === "GET" && req.url === "/health") {
      return json(200, { ok: true, pet: "taffy" });
    }
    if (req.method !== "POST" || !String(req.url || "").startsWith("/status")) {
      return json(404, { ok: false, error: "not-found" });
    }
    if (req.headers["x-pet-token"] !== token) {
      return json(401, { ok: false, error: "bad-token" });
    }

    let body = "";
    let aborted = false;
    req.on("data", (chunk) => {
      if (aborted) return;
      body += chunk;
      if (body.length > MAX_BODY) {
        aborted = true;
        json(413, { ok: false, error: "too-large" });
        req.destroy();
      }
    });
    req.on("end", () => {
      if (aborted) return;
      let payload;
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        return json(400, { ok: false, error: "bad-json" });
      }
      const state = String(payload.state == null ? "" : payload.state).trim().toLowerCase().slice(0, 32);
      const text = typeof payload.text === "string" ? payload.text.slice(0, 200) : "";
      if (typeof onStatus === "function") {
        try {
          onStatus({ state, text });
        } catch (error) {
          return json(500, { ok: false, error: "handler-failed" });
        }
      }
      json(200, { ok: true, state });
    });
    return undefined;
  };

  let server = null;
  let boundPort = 0;

  function listen(attempt = 0) {
    return new Promise((resolve, reject) => {
      const candidate = http.createServer(handler);
      const onError = (error) => {
        candidate.removeAllListeners();
        try {
          candidate.close();
        } catch {}
        if (error && error.code === "EADDRINUSE" && attempt + 1 < maxAttempts) {
          listen(attempt + 1).then(resolve, reject);
          return;
        }
        reject(error);
      };
      candidate.once("error", onError);
      candidate.listen(port + attempt, host, () => {
        candidate.removeListener("error", onError);
        server = candidate;
        // port=0 时由系统分配，必须从 address() 读真实端口
        const address = candidate.address();
        boundPort = address && address.port ? address.port : port + attempt;
        resolve(boundPort);
      });
    });
  }

  return {
    listen,
    get port() {
      return boundPort;
    },
    close() {
      return new Promise((resolve) => {
        if (!server) return resolve();
        server.close(() => resolve());
        server = null;
      });
    },
  };
}

module.exports = { createAgentServer, DEFAULT_PORT, MAX_BODY };
