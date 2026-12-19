// 从公开语音数据集里切出塔菲的几句台词，做桌宠的语音。
// 用法: node tools/fetch-voice.mjs
//
// ⚠️ 版权：这段录音是她的演出内容。数据集页面上标了 MIT，但那是**上传者的声明**，
//    演出本身的权利在她/角色方。所以：
//      · 只用于这台机器的个人自用（和模型的使用条款一致）
//      · package.json 的 build.files 已经把 assets/voice/** 排除掉，
//        **打包出来的安装包不会带这些音频**，不会二次分发
//      · 不要把它们单独传出去
//    想彻底不用：删掉 assets/voice/ 即可，会自动退回合成音效。
//
// 原理：源文件是 1.4GB 的整场直播 WAV，但 metadata.jsonl 给出了每句的时间戳，
// WAV 又是未压缩 PCM —— 所以只按字节范围下载需要的那几秒，不用下整个文件。

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { auditWav, readSamples } from "./sfx-audit.cjs";

const ROOT = path.join(import.meta.dirname, "..");
const OUT = path.join(ROOT, "assets", "voice");
const TMP = path.join(ROOT, "_tmp_voice");

const SOURCE = {
  label: "KYOU-0/Ace-Taffy-voice",
  url: "https://huggingface.co/datasets/KYOU-0/Ace-Taffy-voice/resolve/main/raw/2025-06-26_21-15/audio.wav",
  rate: 48000,
  channels: 2,
  bits: 16,
  dataOffset: 44, // 标准 44 字节头，实测过
};

// 时间戳直接取自数据集 metadata.jsonl 里对应的句子
const CLIPS = [
  { cue: "tap", start: 1443.106, end: 1444.286, text: "谢谢喵" },
  { cue: "touch", start: 7130.562, end: 7131.486, text: "喵喵喵喵" },
  { cue: "stomp", start: 6351.042, end: 6352.446, text: "不要不不不" },
  { cue: "peace", start: 1729.826, end: 1730.8, text: "喵了喵" },
  { cue: "done", start: 1176.674, end: 1177.854, text: "辛苦喵" },
  { cue: "error", start: 7076.354, end: 7077.694, text: "诶怎么回事呀" },
];

const bytesPerFrame = (SOURCE.bits / 8) * SOURCE.channels;
const PAD = 0.04; // 前后各留 40ms，避免把起音/尾音削掉

function fetchRange(from, to, target) {
  const args = [
    "-sSL",
    "-m",
    "120",
    "-r",
    from + "-" + to,
    "-o",
    target,
    SOURCE.url,
  ];
  execFileSync("curl", args, { stdio: "pipe" });
  return fs.readFileSync(target);
}

// 立体声 PCM -> 单声道 Float32
function decode(buffer) {
  const frames = Math.floor(buffer.length / bytesPerFrame);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const left = buffer.readInt16LE(i * bytesPerFrame) / 32768;
    const right = buffer.readInt16LE(i * bytesPerFrame + 2) / 32768;
    out[i] = (left + right) / 2;
  }
  return out;
}

// 裁掉首尾静音 -> 淡入淡出 -> 归一化
function polish(samples, rate) {
  const threshold = 0.015;
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) start++;
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < threshold) end--;
  if (end - start < rate * 0.05) return null;

  const padFrames = Math.floor(rate * 0.02);
  const from = Math.max(0, start - padFrames);
  const to = Math.min(samples.length - 1, end + padFrames);
  const slice = samples.slice(from, to + 1);

  const fade = Math.max(1, Math.floor(rate * 0.01));
  let peak = 0;
  for (const v of slice) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 1e-6 ? 0.82 / peak : 1;
  for (let i = 0; i < slice.length; i++) {
    let v = slice[i] * gain;
    if (i < fade) v *= i / fade;
    if (i >= slice.length - fade) v *= (slice.length - 1 - i) / fade;
    slice[i] = v;
  }
  return slice;
}

function writeWav(file, samples, rate) {
  const n = samples.length;
  const buffer = Buffer.alloc(44 + n * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + n * 2, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buffer);
  return buffer;
}

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

let bad = 0;
for (const clip of CLIPS) {
  const from = clip.start - PAD;
  const to = clip.end + PAD;
  const byteFrom = SOURCE.dataOffset + Math.floor(from * SOURCE.rate) * bytesPerFrame;
  const byteTo = SOURCE.dataOffset + Math.ceil(to * SOURCE.rate) * bytesPerFrame - 1;
  const raw = path.join(TMP, clip.cue + ".pcm");
  let buffer;
  try {
    buffer = fetchRange(byteFrom, byteTo, raw);
  } catch (error) {
    console.log(clip.cue.padEnd(6) + " ✗ 下载失败 " + (error && error.message));
    bad++;
    continue;
  }
  const samples = polish(decode(buffer), SOURCE.rate);
  if (!samples) {
    console.log(clip.cue.padEnd(6) + " ✗ 切出来几乎是静音（时间戳偏了？）");
    bad++;
    continue;
  }
  const outPath = path.join(OUT, clip.cue + ".wav");
  const written = writeWav(outPath, samples, SOURCE.rate);
  const audit = auditWav(written);
  if (!audit.ok) bad++;
  console.log(
    clip.cue.padEnd(6) +
      clip.text.padEnd(8) +
      String(audit.seconds).padStart(5) + "s  " +
      String((written.length / 1024).toFixed(0)).padStart(4) + "KB  " +
      "离群比 " + audit.jumpRatio.toFixed(2) +
      (audit.ok ? "  OK" : "  ✗ 不平滑")
  );
}

fs.rmSync(TMP, { recursive: true, force: true });
if (bad) {
  console.error(bad + " 条没处理成功");
  process.exit(1);
}
console.log("完成。来源：" + SOURCE.label + "（个人自用，勿外传；打包时已排除）");
