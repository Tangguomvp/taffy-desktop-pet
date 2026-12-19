import test from "node:test";
import assert from "node:assert/strict";

import {
  materialInfo,
  textureReport,
  texturesSettled,
  trackLoadErrors,
} from "../renderer/texture-rig.mjs";

const mat = (name, image) => ({ name, map: image === undefined ? null : { image } });

test("materialInfo tells apart no-map / pending / loaded", () => {
  const none = materialInfo(mat("A", undefined)); // 没有 map
  assert.equal(none.hasMap, false);
  assert.equal(none.hasImage, false);

  const pending = materialInfo(mat("B", null)); // 有 map，图还没来
  assert.equal(pending.hasMap, true);
  assert.equal(pending.hasImage, false);

  const loaded = materialInfo(mat("C", { width: 512, height: 512 }));
  assert.equal(loaded.hasMap, true);
  assert.equal(loaded.hasImage, true);
  assert.equal(loaded.width, 512);
});

test("image size falls back across image element flavours", () => {
  assert.equal(materialInfo(mat("x", { naturalWidth: 256, naturalHeight: 128 })).width, 256);
  assert.equal(materialInfo(mat("x", { videoWidth: 64, videoHeight: 32 })).height, 32);
});

// 第一版用 width/height 判"有没有坏"，结果 31/31 全被误判——
// 因为图还没解码完时 naturalWidth 就是 0。判据必须是 image 在不在。
test("a pending image is NOT reported as broken just because it has no size yet", () => {
  const pending = materialInfo(mat("B", {})); // 有 image 对象，但宽高都是 0
  assert.equal(pending.hasImage, true);
  const report = textureReport([pending]);
  assert.equal(report.ok, true, "有 image 就不算坏，哪怕还没解码");
  assert.deepEqual(report.broken, []);
});

test("materials with no texture are listed separately, not as failures", () => {
  const report = textureReport([materialInfo(mat("A", undefined)), materialInfo(mat("B", { width: 8, height: 8 }))]);
  assert.equal(report.ok, true);
  assert.deepEqual(report.untextured, ["A"]);
  assert.equal(report.textured, 1);
  assert.equal(report.total, 2);
});

test("a material whose texture request failed is broken", () => {
  const report = textureReport([materialInfo(mat("Face", null))]);
  assert.equal(report.ok, false);
  assert.deepEqual(report.broken, ["Face"]);
});

test("texturesSettled is false while any map is still pending", () => {
  const loaded = { map: { image: {} } };
  const pending = { map: { image: null } };
  const noMap = { map: null };
  assert.equal(texturesSettled([]), true);
  assert.equal(texturesSettled([loaded, noMap]), true);
  assert.equal(texturesSettled([loaded, pending]), false);
});

test("load error tracking dedupes and can be cleared", () => {
  const fakeManager = { onError: null };
  const tracker = trackLoadErrors(fakeManager);
  assert.equal(typeof fakeManager.onError, "function", "应该挂上 onError");

  fakeManager.onError("tex/a.png");
  fakeManager.onError("tex/b.png");
  fakeManager.onError("tex/a.png"); // 同一张图被多个材质引用
  assert.deepEqual(tracker.report().failed, ["tex/a.png", "tex/b.png"]);
  assert.equal(tracker.report().ok, false);

  tracker.clear();
  assert.equal(tracker.report().ok, true);
  assert.deepEqual(tracker.report().failed, []);
});

test("load error tracking keeps a previous handler alive", () => {
  let chained = 0;
  const fakeManager = { onError: () => { chained += 1; } };
  const tracker = trackLoadErrors(fakeManager);
  fakeManager.onError("x");
  assert.equal(chained, 1, "原来的 onError 不能被顶掉");
  assert.deepEqual(tracker.report().failed, ["x"]);
});
