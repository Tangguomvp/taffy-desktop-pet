// WAV 的"平滑度"体检：把"有没有咔哒声"变成可断言的数。
//
// 咔哒声的成因是波形**突变**。但直接看"相邻样本最大跳变"会被高频误伤：
// 1046Hz 的正弦在 22050Hz 采样下每样本本来就会变 0.15，那是正常声音不是咔哒。
//
// 所以用**离群比**：maxDelta / 99 分位 delta。
//   - 平滑的正弦/噪声：所有 delta 都差不多，比值 ≈ 1~2
//   - 硬切 / 起跳 / 拼接断裂：一个 delta 比别的高一个量级，比值 > 5
// 再配合"首尾贴着 0"，两件事一起判。

const RATE = 22050;

function readSamples(buffer) {
  if (!buffer || buffer.length < 46) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") return null;
  let offset = 12;
  let dataOffset = -1;
  let dataLength = 0;
  let channels = 1;
  let bits = 16;
  let rate = RATE;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      channels = buffer.readUInt16LE(body + 2);
      rate = buffer.readUInt32LE(body + 4);
      bits = buffer.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataOffset = body;
      dataLength = size;
      break;
    }
    offset = body + size + (size % 2);
  }
  if (dataOffset < 0 || bits !== 16) return null;
  const count = Math.floor(dataLength / 2 / channels);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = buffer.readInt16LE(dataOffset + i * 2 * channels) / 32768;
  }
  return { samples, rate };
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[index];
}

// jumpRatio 是主判据（与频率/内容无关）。maxJump 只是兜底上限：
// 真实语音的爆破音本来就会有 0.4~0.5 的瞬时跳变，所以不能卡太死。
function auditWav(buffer, { maxJump = 0.6, jumpRatio = 3, edgeTolerance = 0.02 } = {}) {
  const parsed = readSamples(buffer);
  if (!parsed) {
    return {
      ok: false,
      error: "无法解析 WAV",
      seconds: 0,
      peak: 0,
      maxDelta: 1,
      jumpRatio: 99,
      startLevel: 1,
      endLevel: 1,
    };
  }
  const { samples, rate } = parsed;
  let peak = 0;
  const deltas = new Float32Array(Math.max(0, samples.length - 1));
  for (let i = 0; i < samples.length; i++) {
    peak = Math.max(peak, Math.abs(samples[i]));
    if (i > 0) deltas[i - 1] = Math.abs(samples[i] - samples[i - 1]);
  }
  const sorted = Array.from(deltas).sort((a, b) => a - b);
  const maxDelta = sorted.length ? sorted[sorted.length - 1] : 0;
  const p99 = percentile(sorted, 0.99);
  const ratio = p99 > 1e-6 ? maxDelta / p99 : 1;
  const startLevel = Math.abs(samples[0] || 0);
  const endLevel = Math.abs(samples[samples.length - 1] || 0);

  const smooth = maxDelta <= maxJump && ratio <= jumpRatio;
  const edgesQuiet = startLevel <= edgeTolerance && endLevel <= edgeTolerance;
  return {
    ok: smooth && edgesQuiet && peak > 0.1 && peak <= 1,
    seconds: Math.round((samples.length / (rate || RATE)) * 100) / 100,
    peak: Math.round(peak * 100) / 100,
    maxDelta: Math.round(maxDelta * 1000) / 1000,
    jumpRatio: Math.round(ratio * 100) / 100,
    startLevel: Math.round(startLevel * 1000) / 1000,
    endLevel: Math.round(endLevel * 1000) / 1000,
  };
}

module.exports = { auditWav, readSamples };
