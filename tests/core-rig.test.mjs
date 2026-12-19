import test from "node:test";
import assert from "node:assert/strict";

import { CORE_RIG_REQUIRED, HAND_RIG_REQUIRED, checkRig, coreRigReport } from "../renderer/arm-ik.mjs";

// 一套"完整"的骨名：核心骨 + 两侧手部骨
function fullRig() {
  const names = CORE_RIG_REQUIRED.map((req) => req.alts[0]);
  for (const side of ["R", "L"]) {
    const p = side === "R" ? "右" : "左";
    for (const alts of HAND_RIG_REQUIRED.wrist) names.push(p + alts[0]);
    for (const joints of Object.values(HAND_RIG_REQUIRED.fingers)) {
      for (const alts of joints) names.push(p + alts[0]);
    }
  }
  return names;
}

test("a full skeleton passes the whole check", () => {
  const report = checkRig(fullRig());
  assert.equal(report.ok, true, report.problems.join("; "));
  assert.equal(report.core.ok, true);
  assert.equal(report.hand.ok, true);
  assert.equal(report.warnings.length, 0);
});

test("a missing critical core bone fails", () => {
  const names = fullRig().filter((n) => n !== "頭");
  const report = coreRigReport(names);
  assert.equal(report.ok, false);
  assert.equal(report.missingCritical.length, 1);
  assert.ok(report.missingCritical[0].includes("頭"), report.missingCritical[0]);
});

test("a missing optional core bone only warns", () => {
  const names = fullRig().filter((n) => n !== "首");
  const report = checkRig(names);
  assert.equal(report.ok, true, "次要骨缺失不该让整体失败");
  assert.equal(report.core.ok, true);
  assert.ok(report.warnings.some((w) => w.includes("首")), report.warnings.join("; "));
  assert.equal(report.problems.length, 0);
});

test("leg and knee bones accept their aliases", () => {
  // 腿在 pet.js 里是 boneAny 找的，所以别名要认
  const names = fullRig()
    .filter((n) => !["右足D", "左足D", "右ひざD", "左ひざD"].includes(n))
    .concat(["右足", "左腿", "右膝", "左膝"]);
  const report = coreRigReport(names);
  assert.equal(report.ok, true, report.missingCritical.join("; "));
});

// pet.js 里腕/ひじ是**精确**找 D 骨的（bone("右腕D")），没有别名兜底。
// 这条测试把"检查要和实际查找写法一致"这件事钉住：别顺手给检查加别名，
// 那样检查过了代码照样失效。
test("arm bones require the exact D bone, matching how pet.js looks them up", () => {
  const names = fullRig().filter((n) => n !== "右腕D").concat(["右腕"]);
  const report = coreRigReport(names);
  assert.equal(report.ok, false, "只有 右腕 没有 右腕D 时，应该算缺骨");
  assert.ok(report.missingCritical.some((k) => k.includes("右腕")), report.missingCritical.join("; "));
});

test("a core-clean model with a broken hand rig still fails overall", () => {
  const names = fullRig().filter((n) => n !== "左人指２");
  const report = checkRig(names);
  assert.equal(report.core.ok, true);
  assert.equal(report.hand.ok, false);
  assert.equal(report.ok, false);
  assert.ok(report.problems.some((p) => p.includes("左人指２")), report.problems.join("; "));
});

test("an unrelated skeleton reports both layers", () => {
  const report = checkRig(["センター", "右足D"]);
  assert.equal(report.ok, false);
  const text = report.problems.join(" ");
  assert.ok(text.includes("核心骨缺失"), text);
  assert.ok(text.includes("腕部失效") || text.includes("腕部") || text.includes("手指"), text);
});
