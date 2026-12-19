// AI 编程代理状态 → 桌宠反应。
//
// 由主进程的本地接口（POST /status）驱动，见 docs/COMPANION.md。
// 这里只做纯映射，不碰 DOM —— 方便单测，也方便以后加状态。
//
// emotion 必须是 pet.js EMOTIONS 里存在的键；action 必须是 ACTIONS 里的 id。
// 刻意不给每个状态都配动作：代理跑起来会高频上报，动不动就切动作会很吵。

export const AGENT_REACTIONS = {
  // 开始思考 / 规划
  thinking: { emotion: "omega", action: "tilt", line: "让塔菲想想喵…" },
  // 正在写代码（高频状态，不配动作，避免打断）
  coding: { emotion: "think", action: null, line: null },
  // 在跑命令 / 测试
  running: { emotion: "smug", action: null, line: null },
  // 等用户确认
  waiting: { emotion: "omega", action: "nod", line: "等你点头喵。" },
  // 出错
  error: { emotion: "angry", action: "shake", line: "报错了喵！" },
  // 完工
  done: { emotion: "happy", action: "spin", line: "写完啦喵！" },
  // 空闲 / 代理退出
  idle: { emotion: "idle", action: null, line: null },
};

export const AGENT_STATES = Object.keys(AGENT_REACTIONS);

// 兼容常见别名，避免调用方为了"对得上"去记精确字符串
const ALIASES = {
  think: "thinking",
  plan: "thinking",
  planning: "thinking",
  write: "coding",
  writing: "coding",
  edit: "coding",
  exec: "running",
  execute: "running",
  run: "running",
  test: "running",
  testing: "running",
  confirm: "waiting",
  waiting_for_input: "waiting",
  ask: "waiting",
  fail: "error",
  failed: "error",
  error: "error",
  finish: "done",
  finished: "done",
  complete: "done",
  completed: "done",
  success: "done",
  idle: "idle",
  stop: "idle",
};

export function normalizeAgentState(state) {
  const key = String(state == null ? "" : state).trim().toLowerCase();
  if (!key) return null;
  if (AGENT_REACTIONS[key]) return key;
  const mapped = ALIASES[key];
  return mapped && AGENT_REACTIONS[mapped] ? mapped : null;
}

export function agentReaction(state) {
  const key = normalizeAgentState(state);
  return key ? { state: key, ...AGENT_REACTIONS[key] } : null;
}
