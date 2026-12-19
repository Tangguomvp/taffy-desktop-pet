import test from "node:test";
import assert from "node:assert/strict";

import { materialInfo, materialReport } from "../renderer/texture-rig.mjs";

const make = ({ name = "m", opacity = 1, transparent = false, visible = true } = {}) => ({
  name,
  opacity,
  transparent,
  visible,
});

test("a normal material passes", () => {
  const report = materialReport([materialInfo(make())]);
  assert.equal(report.ok, true);
  assert.deepEqual(report.invisible, []);
  assert.equal(report.total, 1);
});

test("opacity outside 0..1 is a hard failure", () => {
  for (const opacity of [-0.5, 1.5, NaN]) {
    const report = materialReport([materialInfo(make({ opacity }))]);
    assert.equal(report.ok, false, "opacity=" + opacity + " 应该是硬失败");
    assert.equal(report.unreadable.length, 1);
  }
});

test("visible false and opacity ~0 are reported as invisible, not failures", () => {
  const report = materialReport([
    materialInfo(make({ name: "hidden", visible: false })),
    materialInfo(make({ name: "ghost", opacity: 0.001 })),
    materialInfo(make({ name: "ok", opacity: 0.9 })),
  ]);
  assert.equal(report.ok, true, "看不见不等于坏，不该拦启动");
  assert.deepEqual(report.invisible.length, 2);
  assert.ok(report.invisible.some((n) => n.includes("hidden")));
  assert.ok(report.invisible.some((n) => n.includes("ghost")));
});

test("semi-transparent cloth is not flagged", () => {
  // 蕾丝/薄纱这类 opacity 0.5 是正常的
  const report = materialReport([materialInfo(make({ opacity: 0.5, transparent: true }))]);
  assert.equal(report.ok, true);
  assert.deepEqual(report.invisible, []);
});

// 换装模型里确实有一批"默认隐藏的备用部件"（蝴蝶结、猫耳、圣诞帽…），
// 它们 opacity 就是 0。这条测试把这个事实钉住：报出来，但不算失败。
test("a model full of intentionally hidden parts still passes", () => {
  const mats = ["BowknotUP", "CatEar", "SantaHat", "Body"].map((name) =>
    materialInfo(make({ name, opacity: name === "Body" ? 1 : 0 }))
  );
  const report = materialReport(mats);
  assert.equal(report.ok, true);
  assert.equal(report.invisible.length, 3);
});

test("materialInfo reads the fields it needs, with sane defaults", () => {
  assert.equal(materialInfo({ name: "x" }).opacity, 1, "缺 opacity 时按 1 处理");
  assert.equal(materialInfo({ name: "x", visible: false }).visible, false);
  assert.equal(materialInfo(null).name, "(未命名材质)");
  assert.equal(materialInfo(null).visible, true);
});

test("an empty material list is a no-op", () => {
  assert.equal(materialReport([]).ok, true);
  assert.equal(materialReport(null).total, 0);
});
