// 生成"语音台词"占位素材（Windows SAPI 中文女声）。
// 用法: node tools/make-voices.mjs
//
// ⚠️ 这是**占位**，不是塔菲的真声音。真录音请直接替换 assets/voice/*.wav
//    （同名即可，格式任意 <audio> 能读的）。
// 没有这些文件时，桌宠会自动退回音效（见 renderer/sound.mjs 的 playCue）。
//
// 台词取自她常说的那几句风格，尽量短 —— 桌宠的语音一长就吵。

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { auditWav, readSamples } from "./sfx-audit.cjs";

const ROOT = path.join(import.meta.dirname, "..");
const OUT = path.join(ROOT, "assets", "voice");
const RAW = path.join(OUT, "raw");

// 名称要跟 renderer/sound.mjs 里的 VOICE_FALLBACK 对上
const LINES = {
  tap: "干什么喵",
  touch: "别摸啦喵",
  stomp: "哼！",
  peace: "耶",
  done: "写完啦喵",
  error: "报错了喵",
};

const VOICE = "Microsoft Huihui Desktop";

function synth(name, text) {
  const target = path.join(RAW, name + ".wav").replace(/\\/g, "\\\\");
  const safeText = text.replace(/'/g, "''");
  const script = [
    "Add-Type -AssemblyName System.Speech",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    "$s.SelectVoice('" + VOICE + "')",
    "try { $s.Rate = 2 } catch {}",
    "$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)",
    "$s.SetOutputToWaveFile('" + target + "', $fmt)",
    "$ssml = \"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><prosody rate='+12%' pitch='+25%'>" + safeText + "</prosody></speak>\"",
    "$s.SpeakSsml($ssml)",
    "$s.Dispose()",
  ].join("\n");
  execFileSync("powershell", ["-NoProfile", "-Command", script], { stdio: "pipe" });
}

// SAPI 的输出首尾都有静音、而且直接截断会有咔哒声，所以统一裁一刀再淡入淡出
function polish(buffer) {
  const parsed = readSamples(buffer);
  if (!parsed) return null;
  const { samples, rate } = parsed;
  const threshold = 0.02;
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) start++;
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < threshold) end--;
  if (end - start < rate * 0.05) return null;
  // 前后各留 30ms 余量，避免把起音/尾音削掉
  const pad = Math.floor(rate * 0.03);
  start = Math.max(0, start - pad);
  end = Math.min(samples.length - 1, end + pad);

  const slice = samples.slice(start, end + 1);
  const fade = Math.max(1, Math.floor(rate * 0.008));
  let peak = 0;
  for (const v of slice) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 1e-6 ? 0.75 / peak : 1;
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
  return buffer.length;
}

fs.mkdirSync(RAW, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

// 保护：assets/voice 里可能已经是**真录音**（tools/fetch-voice.mjs 切出来的），
// 这个脚本只是生成占位，不能把真声音盖掉。要覆盖得显式加 --force。
const force = process.argv.includes("--force");
let skipped = 0;

let bad = 0;
for (const [name, text] of Object.entries(LINES)) {
  const existing = path.join(OUT, name + ".wav");
  if (!force && fs.existsSync(existing)) {
    console.log(name.padEnd(6) + text.padEnd(8) + "已存在，跳过（要覆盖加 --force）");
    skipped++;
    continue;
  }
  synth(name, text);
  const rawPath = path.join(RAW, name + ".wav");
  const parsed = readSamples(fs.readFileSync(rawPath));
  const polished = polish(fs.readFileSync(rawPath));
  if (!polished || !parsed) {
    console.log(name.padEnd(6) + " ✗ 生成失败（SAPI 没出声？）");
    bad++;
    continue;
  }
  const outPath = path.join(OUT, name + ".wav");
  const bytes = writeWav(outPath, polished, parsed.rate);
  const audit = auditWav(fs.readFileSync(outPath));
  if (!audit.ok) bad++;
  console.log(
    name.padEnd(6) + text.padEnd(8) +
      String(audit.seconds).padStart(5) + "s  " +
      String((bytes / 1024).toFixed(0)).padStart(4) + "KB  " +
      "跳变 " + audit.maxDelta.toFixed(2) + " 离群比 " + audit.jumpRatio.toFixed(2) +
      (audit.ok ? "  OK" : "  ✗ 不平滑")
  );
}

fs.rmSync(RAW, { recursive: true, force: true });
if (skipped) console.log(skipped + " 条已存在被跳过。");
if (bad) {
  console.error(bad + " 条语音没生成好");
  process.exit(1);
}
console.log("完成。想换成真录音：直接用同名 wav/mp3 覆盖 assets/voice/ 里的文件。");
