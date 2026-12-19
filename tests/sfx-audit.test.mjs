import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { auditWav } from "../tools/sfx-audit.cjs";

const RATE = 22050;

function wav(samples) {
  const n = samples.length;
  const buffer = Buffer.alloc(44 + n * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + n * 2, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(RATE, 24);
  buffer.writeUInt32LE(RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  return buffer;
}

// 生成"一个正规的短音"：淡入淡出都有，模拟真实音效该有的样子
const sine = (seconds, hz, amp = 0.5) => {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  const fade = Math.floor(RATE * 0.005); // 5ms
  for (let i = 0; i < n; i++) {
    const envelope = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = Math.sin((2 * Math.PI * hz * i) / RATE) * amp * Math.max(0, envelope);
  }
  return out;
};

// 检查器自己必须先被检查：它要是抓不到人为制造的咔哒声，那"全部 OK"就没意义
test("a smooth sine passes", () => {
  const report = auditWav(wav(sine(0.2, 440)));
  assert.equal(report.ok, true, JSON.stringify(report));
});

test("a high-frequency sine is not mistaken for a click", () => {
  // 1046Hz 在 22050Hz 下每样本本来就会变 0.15 —— 这是正常声音
  const report = auditWav(wav(sine(0.3, 1046, 0.5)));
  assert.equal(report.ok, true, "高频不该被误判：" + JSON.stringify(report));
  assert.ok(report.maxDelta > 0.1, "本来就该有不小的跳变");
  assert.ok(report.jumpRatio < 2, "但不是离群值");
});

test("a hard start (no attack) is caught", () => {
  const samples = sine(0.2, 440);
  // 把开头拉满，制造起跳
  for (let i = 0; i < 40; i++) samples[i] = 0.6;
  const report = auditWav(wav(samples));
  assert.equal(report.ok, false, "起跳应该被抓住：" + JSON.stringify(report));
});

test("a single discontinuity in the middle is caught", () => {
  const samples = sine(0.3, 330);
  const mid = Math.floor(samples.length / 2);
  // 单点冲激：这才是真正的"咔哒"（相位翻转若发生在过零点其实听不出来）
  samples[mid] += 0.8;
  const report = auditWav(wav(samples));
  assert.equal(report.ok, false, "中间断裂应该被抓住：" + JSON.stringify(report));
  assert.ok(report.jumpRatio > 3, "离群比应该很大：" + report.jumpRatio);
});

test("a sound that ends mid-waveform is caught", () => {
  // 最后一帧不在 0 —— 播放结束时会"咔"一声
  const samples = sine(0.2, 440);
  const n = samples.length;
  for (let i = n - 200; i < n; i++) samples[i] = 0.5; // 硬截断
  const report = auditWav(wav(samples));
  assert.equal(report.ok, false, "结尾硬截断应该被抓住：" + JSON.stringify(report));
});

test("silence is rejected (peak too low)", () => {
  assert.equal(auditWav(wav(new Float32Array(1000))).ok, false);
});

test("garbage input does not throw", () => {
  assert.equal(auditWav(Buffer.alloc(10)).ok, false);
  assert.equal(auditWav(null).ok, false);
});

// 仓库里实际的音效也要一直平滑 —— 以后谁改坏了合成器，这条会红
test("every shipped sound effect is smooth", () => {
  const dir = path.join(import.meta.dirname, "..", "assets", "sfx");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".wav"));
  assert.ok(files.length >= 5, "至少 5 个音效");
  for (const file of files) {
    const report = auditWav(fs.readFileSync(path.join(dir, file)));
    assert.equal(report.ok, true, file + " 不平滑：" + JSON.stringify(report));
    assert.ok(report.peak > 0.2, file + " 太小声：" + report.peak);
  }
});
