import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { DEFAULT_PORT, MAX_BODY, createAgentServer } from "../agent-server.cjs";

const TOKEN = "test-token-123";

// 起一个真服务器打真请求 —— 这块的坑（token、方法、大小限制）只有真发请求才测得出来
function startServer(port = 0) {
  const calls = [];
  const server = createAgentServer({
    token: TOKEN,
    port,
    onStatus: (payload) => calls.push(payload),
  });
  return server.listen().then(() => ({ server, calls }));
}

function request(port, { method = "POST", path = "/status", token = TOKEN, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: {
          ...(token ? { "x-pet-token": token } : {}),
          "content-type": "application/json",
          ...(payload ? { "content-length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, json });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test("health endpoint answers without a token", async () => {
  const { server } = await startServer();
  try {
    const res = await request(server.port, { method: "GET", path: "/health", token: null });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
  } finally {
    await server.close();
  }
});

test("status requires the token", async () => {
  const { server, calls } = await startServer();
  try {
    const res = await request(server.port, { body: { state: "coding" }, token: null });
    assert.equal(res.status, 401);
    assert.equal(calls.length, 0, "没带 token 不能触发回调");
  } finally {
    await server.close();
  }
});

test("a valid status reaches the handler, normalized", async () => {
  const { server, calls } = await startServer();
  try {
    const res = await request(server.port, { body: { state: "  CODING ", text: "写第 3 个文件" } });
    assert.equal(res.status, 200);
    assert.deepEqual(calls, [{ state: "coding", text: "写第 3 个文件" }]);
  } finally {
    await server.close();
  }
});

test("unknown methods and paths are rejected", async () => {
  const { server } = await startServer();
  try {
    assert.equal((await request(server.port, { method: "GET", path: "/status" })).status, 404);
    assert.equal((await request(server.port, { path: "/nope" })).status, 404);
  } finally {
    await server.close();
  }
});

test("broken JSON is a 400, not a crash", async () => {
  const { server, calls } = await startServer();
  try {
    const res = await request(server.port, { body: "{not json" });
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  } finally {
    await server.close();
  }
});

test("oversized bodies are refused", async () => {
  const { server } = await startServer();
  try {
    const huge = "x".repeat(MAX_BODY + 512);
    const res = await request(server.port, { body: JSON.stringify({ state: "coding", text: huge }) });
    assert.ok(res.status === 413 || res.status === 400, "应该是 413 或 400，实际 " + res.status);
  } finally {
    await server.close();
  }
});

test("text is truncated and long states are trimmed", async () => {
  const { server, calls } = await startServer();
  try {
    await request(server.port, { body: { state: "a".repeat(80), text: "b".repeat(500) } });
    assert.equal(calls[0].state.length, 32);
    assert.equal(calls[0].text.length, 200);
  } finally {
    await server.close();
  }
});

test("an occupied port falls back to the next one", async () => {
  const first = await startServer(DEFAULT_PORT + 200);
  try {
    const second = await startServer(DEFAULT_PORT + 200);
    try {
      assert.notEqual(second.server.port, first.server.port, "端口被占时要顺延");
    } finally {
      await second.server.close();
    }
  } finally {
    await first.server.close();
  }
});

test("a handler that throws still answers the caller", async () => {
  const server = createAgentServer({
    token: TOKEN,
    port: 0,
    onStatus: () => {
      throw new Error("boom");
    },
  });
  const port = await server.listen();
  try {
    const res = await request(port, { body: { state: "coding" } });
    assert.equal(res.status, 500);
  } finally {
    await server.close();
  }
});
