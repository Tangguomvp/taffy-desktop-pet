// 表情 morph 自检
//
// morph（MMD 的「モーフ」）是脸部的形变通道：眨眼、口型、各种情绪表情全靠它。
// 它和骨骼是**两套命名空间**，缺了同样会静默失效——脸不动，但没有任何报错。
// 所以和骨架一样，把"需要哪些 morph"写成数据，绑定模型时对一遍。

// 模型无关的基础 morph。anyOf = 任一存在即可（同一功能在不同模型里叫法不同，
// 比如眨眼有 まばたき / 眨眼 / blink 三种写法）。
export const BASE_MORPH_GROUPS = [
  { key: "眨眼", anyOf: ["まばたき", "眨眼", "blink"], critical: true },
  { key: "口型（口）", anyOf: ["口"], critical: false },
  { key: "口型 あ", anyOf: ["あ"], critical: false },
  { key: "口型 い", anyOf: ["い"], critical: false },
  { key: "口型 う", anyOf: ["う"], critical: false },
  { key: "口型 え", anyOf: ["え"], critical: false },
  { key: "口型 お", anyOf: ["お"], critical: false },
  { key: "视线 上", anyOf: ["上"], critical: false },
  { key: "视线 下", anyOf: ["下"], critical: false },
];

// 把一个情绪表（EMOTIONS）换成"每个表情需要哪些 morph"。
// 同一个表情的多个 morph 是 allOf：少一个这个表情就不完整。
export function emotionMorphGroups(emotions) {
  return Object.entries(emotions || {}).map(([id, spec]) => ({
    key: "表情 " + id,
    allOf: Object.keys((spec && spec.morphs) || {}),
    critical: false,
  }));
}

// 纯函数：给一组要求和"模型实际有的 morph 名"，报出缺了什么。
export function morphRigReport(groups, presentNames) {
  const present = new Set(presentNames || []);
  const missingCritical = [];
  const missingOptional = [];
  for (const group of groups || []) {
    const missing = [];
    if (group.anyOf && group.anyOf.length && !group.anyOf.some((n) => present.has(n))) {
      missing.push(group.anyOf.join(" / "));
    }
    for (const name of group.allOf || []) {
      if (!present.has(name)) missing.push(name);
    }
    if (!missing.length) continue;
    const text = group.key + "（缺 " + missing.join("、") + "）";
    (group.critical ? missingCritical : missingOptional).push(text);
  }
  return { ok: missingCritical.length === 0, missingCritical, missingOptional };
}
