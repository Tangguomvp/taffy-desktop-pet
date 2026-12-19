// 生成桌宠音效（合成，不依赖任何外部素材）。
// 用法: node tools/make-sounds.mjs
// 输出: assets/sfx/*.wav（16-bit 单声道 22050Hz）
//
// 设计目标是"不唐突"：每个音都有起振时间、都有尾音、都不刺耳。
// 具体做法：
//   1. 所有音都过起振（soft attack）——直接起跳会"啪"一声
//   2. 都用指数衰减而不是线性截断——线性收尾会"咔"
//   3. 结尾强制收到 0，首尾各 3ms 淡入淡出
//   4. 统一过低通，去掉把耳朵扎疼的高频
//   5. 基频压低（之前 blip 扫到 1800Hz、chirp 到 1318Hz，太尖）
// tools/sfx-audit.cjs 会把"有没有咔哒声"量化出来（相邻样本最大跳变）。

import fs from "node:fs";
import path from "node:path";
import { auditWav } from "./sfx-audit.cjs";

const RATE = 22050;
const OUT = path.join(import.meta.dirname, "..", "assets", "sfx");
const TAU = Math.PI * 2;

const noise = () => Math.random() * 2 - 1;

function makeLowpass(cutoffHz) {
  const rc = 1 / (TAU * cutoffHz);
  const dt = 1 / RATE;
  const a = dt / (rc + dt);
  let prev = 0;
  return (x) => {
    prev += a * (x - prev);
    return prev;
  };
}

// 起振 + 指数衰减。attack 用余弦让一阶导数也连续，听感更软
function envelope(t, attack, tau) {
  if (t < 0) return 0;
  const rise = t >= attack ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * t) / attack);
  return rise * Math.exp(-t / tau);
}

// 统一收尾：首尾各 3ms 淡到 0，并把峰值归一化到 target
function finish(samples, target = 0.72, fadeMs = 3) {
  const n = samples.length;
  const fade = Math.max(1, Math.floor((RATE * fadeMs) / 1000));
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const gain = peak > 1e-6 ? target / peak : 1;
  for (let i = 0; i < n; i++) {
    let v = samples[i] * gain;
    if (i < fade) v *= i / fade;
    if (i >= n - fade) v *= (n - 1 - i) / fade;
    samples[i] = v;
  }
  return samples;
}

function writeWav(name, samples) {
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
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), buffer);
  return { name, buffer };
}

// ---- 呼噜：低频噪声 + 24.5Hz 调幅（真猫呼噜的频率）。调制度压到 0.3，不嗡嗡响 ----
function purr(seconds = 1.8) {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  const lp1 = makeLowpass(180);
  const lp2 = makeLowpass(90);
  const lp3 = makeLowpass(1400);
  const attack = 0.12;
  const release = 0.16;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const am = 0.7 + 0.3 * Math.sin(TAU * 24.5 * t);
    const body = lp1(noise()) * 0.85 + lp2(noise()) * 0.55;
    const hum = Math.sin(TAU * 55 * t) * 0.16 + Math.sin(TAU * 110 * t) * 0.05;
    const open = Math.min(1, t / attack) * Math.min(1, (seconds - t) / release);
    out[i] = lp3(body * am + hum) * Math.max(0, open);
  }
  return finish(out, 0.5, 8);
}

// ---- 跺脚：低频下滑，没有噪声撞击（那个才是"啪"的来源）----
function thud(seconds = 0.34) {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  const lp = makeLowpass(600);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = 92 * Math.exp(-t * 7) + 58;
    phase += (TAU * f) / RATE;
    const body = Math.sin(phase) + Math.sin(phase * 2) * 0.16;
    out[i] = lp(body * envelope(t, 0.006, 0.11));
  }
  return finish(out, 0.68);
}

// ---- 应答：两声很软的短音（原来是 900->1800Hz 的扫频，太像电子表）----
function blip(seconds = 0.2) {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  const lp = makeLowpass(2600);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = t < 0.06 ? 620 : 784;
    const local = t < 0.06 ? t : t - 0.06;
    const env = envelope(local, 0.008, 0.06);
    out[i] = lp(Math.sin(TAU * f * t) * env * 0.8);
  }
  return finish(out, 0.52);
}

// ---- 剪刀手/卖萌：两声小铃，基频降到 G5/C6，加一点二次谐波但压很低 ----
function chirp(seconds = 0.34) {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  const lp = makeLowpass(3200);
  const notes = [
    { at: 0, f: 784, tau: 0.09 },
    { at: 0.1, f: 1046.5, tau: 0.13 },
  ];
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = 0;
    for (const note of notes) {
      const local = t - note.at;
      if (local < 0) continue;
      const env = envelope(local, 0.01, note.tau);
      v += (Math.sin(TAU * note.f * t) + Math.sin(TAU * note.f * 2 * t) * 0.1) * env;
    }
    out[i] = lp(v * 0.5);
  }
  return finish(out, 0.5);
}

// ---- 转圈：很轻的一阵风。低通扫频范围收到 250~900Hz，不再刺耳 ----
function swoosh(seconds = 0.6) {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  const floor = makeLowpass(1600);
  let lp = makeLowpass(250);
  const step = Math.floor(RATE / 20);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const p = t / seconds;
    if (i % step === 0) lp = makeLowpass(250 + 650 * Math.sin(Math.PI * p));
    const env = Math.sin(Math.PI * p) ** 1.6;
    out[i] = floor(lp(noise()) * env * 0.55);
  }
  return finish(out, 0.4, 6);
}

const makers = [
  ["purr.wav", purr],
  ["thud.wav", thud],
  ["blip.wav", blip],
  ["chirp.wav", chirp],
  ["swoosh.wav", swoosh],
];

let bad = 0;
let totalBytes = 0;
for (const [name, make] of makers) {
  const { buffer } = writeWav(name, make());
  totalBytes += buffer.length;
  const audit = auditWav(buffer);
  const ok = audit.ok;
  if (!ok) bad++;
  console.log(
    name.padEnd(11) +
      String(audit.seconds).padStart(5) + "s  " +
      String((buffer.length / 1024).toFixed(1)).padStart(6) + "KB  " +
      "峰值 " + audit.peak.toFixed(2) +
      "  离群比 " + audit.jumpRatio.toFixed(2) +
      "  首/尾 " + audit.startLevel.toFixed(3) + "/" + audit.endLevel.toFixed(3) +
      (ok ? "  OK" : "  ✗ 有咔哒声")
  );
}
console.log("总大小 " + (totalBytes / 1024).toFixed(1) + " KB");
if (bad) {
  console.error(bad + " 个音效没通过平滑度检查");
  process.exit(1);
}
