import test from "node:test";
import assert from "node:assert/strict";

import {
  BASE_MORPH_GROUPS,
  emotionMorphGroups,
  morphRigReport,
} from "../renderer/morph-rig.mjs";

// 造一套"完整"的 morph 名：每个 anyOf 槽位取第一个候选
const fullMorphs = () => BASE_MORPH_GROUPS.map((g) => g.anyOf[0]).filter(Boolean);

test("a complete morph set passes", () => {
  const report = morphRigReport(BASE_MORPH_GROUPS, fullMorphs());
  assert.equal(report.ok, true, report.missingCritical.join("; "));
  assert.equal(report.missingOptional.length, 0);
});

test("blinking accepts any of its three names", () => {
  for (const name of ["まばたき", "眨眼", "blink"]) {
    const morphs = fullMorphs().filter((n) => n !== "まばたき").concat([name]);
    const report = morphRigReport(BASE_MORPH_GROUPS, morphs);
    assert.equal(report.ok, true, name + " 应该能满足眨眼");
  }
});

test("a model with no blink morph at all is critical", () => {
  const morphs = fullMorphs().filter((n) => !["まばたき", "眨眼", "blink"].includes(n));
  const report = morphRigReport(BASE_MORPH_GROUPS, morphs);
  assert.equal(report.ok, false, "没有眨眼应该是硬失败");
  assert.ok(report.missingCritical.some((m) => m.includes("眨眼")), report.missingCritical.join("; "));
});

test("a missing mouth morph only warns", () => {
  const morphs = fullMorphs().filter((n) => n !== "口");
  const report = morphRigReport(BASE_MORPH_GROUPS, morphs);
  assert.equal(report.ok, true, "缺 口 不该让整体失败（あいうえお 通常还在）");
  assert.ok(report.missingOptional.some((m) => m.includes("口型")), report.missingOptional.join("; "));
});

test("an emotion is complete only when all of its morphs exist", () => {
  const emotions = { happy: { morphs: { 笑い: 0.95, にこり: 0.2 } } };
  const groups = emotionMorphGroups(emotions);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].allOf, ["笑い", "にこり"]);

  const ok = morphRigReport(groups, ["笑い", "にこり"]);
  assert.equal(ok.ok, true);

  const partial = morphRigReport(groups, ["笑い"]);
  assert.equal(partial.ok, true, "情绪 morph 缺失只是观感打折，不算硬失败");
  assert.ok(partial.missingOptional[0].includes("にこり"), partial.missingOptional.join("; "));
  assert.ok(partial.missingOptional[0].includes("happy"), "要指出是哪个表情");
});

test("emotion groups are built from every entry of the table", () => {
  const emotions = {
    a: { morphs: { x: 1 } },
    b: { morphs: { y: 1, z: 1 } },
    c: {},
  };
  const groups = emotionMorphGroups(emotions);
  assert.deepEqual(groups.map((g) => g.key), ["表情 a", "表情 b", "表情 c"]);
  assert.deepEqual(groups[2].allOf, [], "空表情不该崩");
});

test("unknown or empty input is a safe no-op", () => {
  assert.equal(morphRigReport([], []).ok, true);
  assert.equal(morphRigReport(null, null).ok, true);
  assert.equal(emotionMorphGroups(null).length, 0);
});

test("the report names the missing morphs so the log is actionable", () => {
  const report = morphRigReport(BASE_MORPH_GROUPS, ["まばたき"]);
  assert.equal(report.ok, true);
  assert.ok(report.missingOptional.length >= 5, "应该逐条列出缺的口型/视线");
  for (const line of report.missingOptional) {
    assert.ok(line.includes("缺"), "每条要说清缺什么：" + line);
  }
});
