import test from "node:test";
import assert from "node:assert/strict";

import { HAND_RIG_REQUIRED, checkHandRig, handRigReport } from "../renderer/arm-ik.mjs";

// 造一套"完整"的骨名：每个必需槽位取第一个候选
function fullNames(side = "R", variant = 0) {
  const p = side === "R" ? "右" : "左";
  const out = [];
  for (const alts of HAND_RIG_REQUIRED.wrist) {
    out.push(p + (alts[Math.min(variant, alts.length - 1)] || alts[0]));
  }
  for (const joints of Object.values(HAND_RIG_REQUIRED.fingers)) {
    for (const alts of joints) {
      out.push(p + (alts[Math.min(variant, alts.length - 1)] || alts[0]));
    }
  }
  return out;
}

test("a complete rig passes on both sides", () => {
  const names = [...fullNames("R"), ...fullNames("L"), "頭", "上半身"];
  const report = checkHandRig(names);
  assert.equal(report.ok, true, report.problems.join("; "));
  assert.equal(report.problems.length, 0);
});

test("alternative bone names are accepted (手首D / 手首, 全角 / 半角数字)", () => {
  for (const variant of [0, 1, 2]) {
    const side = handRigReport(fullNames("R", variant), "R");
    assert.equal(side.wrist.ok, true, "variant " + variant + " 腕部不该缺骨");
    assert.equal(side.fingers.ok, true, "variant " + variant + " 手指不该缺骨");
  }
});

// 腕部只需要"某个能指向指尖的骨"：手先 → 中指先 → 中指３ 依次兜底。
// 所以丢了 手先 不算坏，中指３ 能顶。
test("losing 手先 alone is fine because 中指３ stands in", () => {
  const names = fullNames("R").filter((n) => !["右手先", "右中指先"].includes(n));
  const report = handRigReport(names, "R");
  assert.equal(report.wrist.ok, true, "中指３ 应该顶上手指导向：" + report.wrist.missing.join("/"));
  assert.equal(report.fingers.ok, true);
});

// 但 中指３ 同时也是手指关节，所以它一丢就是**两层同时坏**——这条把这种
// "共用一个骨"的耦合关系钉住，免得以后有人以为两者独立。
test("the fingertip fallback is also a finger joint, so losing it breaks both", () => {
  const names = fullNames("R").filter((n) => !["右手先", "右中指先", "右中指３"].includes(n));
  const report = handRigReport(names, "R");
  assert.equal(report.wrist.ok, false, "三个候选都没了，腕部该报缺骨");
  assert.equal(report.fingers.ok, false, "中指关节也缺了一节");
  assert.deepEqual(report.fingers.missing.middle, ["右中指３"]);
});

test("a missing finger joint is reported per finger", () => {
  const names = fullNames("R").filter((n) => n !== "右薬指２");
  const report = handRigReport(names, "R");
  assert.equal(report.wrist.ok, true);
  assert.equal(report.fingers.ok, false);
  assert.deepEqual(report.fingers.missing.ring, ["右薬指２"]);
  assert.equal(report.fingers.missing.index, undefined, "别的手指不该被牵连");
});

test("the two sides are checked independently", () => {
  const names = [...fullNames("R"), ...fullNames("L").filter((n) => !n.startsWith("左小指"))];
  const report = checkHandRig(names);
  assert.equal(report.ok, false);
  assert.equal(report.sides.R.fingers.ok, true);
  assert.equal(report.sides.L.fingers.ok, false);
  assert.ok(report.problems.every((p) => p.startsWith("L")), report.problems.join("; "));
});

test("a totally unrelated skeleton reports everything as missing", () => {
  const report = checkHandRig(["頭", "センター", "右足D"]);
  assert.equal(report.ok, false);
  // 两侧各 1 条腕部 + 若干手指问题
  assert.ok(report.problems.length >= 2, "应该两侧都报");
  assert.ok(report.problems.some((p) => p.includes("腕部朝向失效")));
  assert.ok(report.problems.some((p) => p.includes("手指功能失效")));
});

test("problems are human readable and name the missing bones", () => {
  const report = checkHandRig(fullNames("R")); // 只有右手
  const text = report.problems.join(" ");
  assert.ok(text.includes("左"), "应该指出是左侧缺骨");
  assert.ok(text.includes("手首") || text.includes("手先"), "应该点名缺的骨：" + text);
});
