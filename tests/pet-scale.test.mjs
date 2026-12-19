import test from "node:test";
import assert from "node:assert/strict";

import scale from "../pet-scale.cjs";

const {
  PET_BASE_SIZE,
  SCALE_MIN,
  SCALE_MAX,
  OPACITY_MIN,
  clampScale,
  clampOpacity,
  clampVolume,
  scaleToSize,
  widthToScale,
} = scale;

test("scale 1 maps to the base size", () => {
  assert.deepEqual(scaleToSize(1), [PET_BASE_SIZE[0], PET_BASE_SIZE[1]]);
});

test("scale is clamped to the supported range", () => {
  assert.equal(clampScale(9), SCALE_MAX);
  assert.equal(clampScale(0.01), SCALE_MIN);
  assert.equal(clampScale("nonsense"), 1);
  assert.equal(clampScale(NaN), 1);
});

test("size stays proportional at every scale", () => {
  const ratio = PET_BASE_SIZE[1] / PET_BASE_SIZE[0];
  for (const s of [0.5, 0.75, 1, 1.25, 1.7]) {
    const [w, h] = scaleToSize(s);
    // 取整会有一点误差，允许 1px
    assert.ok(Math.abs(h / w - ratio) < 0.01, s + " 的比例跑偏了：" + w + "x" + h);
  }
});

test("width maps back to the same scale", () => {
  for (const s of [0.55, 1, 1.4]) {
    assert.ok(Math.abs(widthToScale(scaleToSize(s)[0]) - s) < 0.01);
  }
});

test("opacity never goes fully transparent", () => {
  // 全透明就等于宠物消失了，用户会以为程序坏了
  assert.equal(clampOpacity(0), OPACITY_MIN);
  assert.equal(clampOpacity(-3), OPACITY_MIN);
  assert.equal(clampOpacity(2), 1);
  assert.equal(clampOpacity(0.6), 0.6);
  assert.equal(clampOpacity(undefined), 1);
});

test("volume clamps to 0..1 and defaults to 0.7", () => {
  assert.equal(clampVolume(0), 0);
  assert.equal(clampVolume(5), 1);
  assert.equal(clampVolume(-1), 0);
  assert.equal(clampVolume(null), 0.7);
  assert.equal(clampVolume(0.35), 0.35);
});

test("values are rounded to two decimals so the settings file stays tidy", () => {
  assert.equal(clampScale(1.234567), 1.23);
  assert.equal(clampOpacity(0.6666), 0.67);
  assert.equal(clampVolume(0.3333), 0.33);
});
