// 缩放 / 不透明度 / 音量的纯计算。主进程 require 它，node --test 也能直接测
// （跟 window-motion.cjs 是同一个套路：把"能用单元测试钉住的部分"从 main.js 里拆出来）。

const PET_BASE_SIZE = [360, 560];
const SCALE_MIN = 0.5;
const SCALE_MAX = 1.7;
const OPACITY_MIN = 0.25;

const round2 = (value) => Math.round(value * 100) / 100;

function clampScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, round2(n)));
}

function scaleToSize(scale) {
  const s = clampScale(scale);
  return [Math.round(PET_BASE_SIZE[0] * s), Math.round(PET_BASE_SIZE[1] * s)];
}

function widthToScale(width) {
  const n = Number(width);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return clampScale(n / PET_BASE_SIZE[0]);
}

function clampOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(1, Math.max(OPACITY_MIN, round2(n)));
}

function clampVolume(value) {
  // null / undefined 表示"没设过"，要退回默认音量；0 是合法的"静音音量"
  if (value == null) return 0.7;
  const n = Number(value);
  if (!Number.isFinite(n)) return 0.7;
  return Math.min(1, Math.max(0, round2(n)));
}

module.exports = {
  PET_BASE_SIZE,
  SCALE_MIN,
  SCALE_MAX,
  OPACITY_MIN,
  clampScale,
  scaleToSize,
  widthToScale,
  clampOpacity,
  clampVolume,
};
