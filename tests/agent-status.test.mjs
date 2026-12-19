import test from "node:test";
import assert from "node:assert/strict";

import { AGENT_REACTIONS, AGENT_STATES, agentReaction, normalizeAgentState } from "../renderer/agent-status.mjs";
import { ACTIONS } from "../renderer/actions.mjs";

// 注：emotion 字段指向 pet.js 的 EMOTIONS，那张表依赖 DOM、不可 import，
// 所以这里只验 action；emotion 的合法性由运行时兜底（未知表情会 console.warn）。

// 这条断言很关键：状态映射里的 action 必须是真实存在的动作 id，
// 否则接口调过来只会静默不播（和之前那些"静默失效"是同一类坑）。
test("every agent reaction points at a real action", () => {
  const ids = new Set(ACTIONS.map((spec) => spec.id));
  for (const [state, reaction] of Object.entries(AGENT_REACTIONS)) {
    if (reaction.action == null) continue;
    assert.ok(ids.has(reaction.action), state + " 指向了不存在的动作 " + reaction.action);
  }
});

test("known states map to a reaction", () => {
  for (const state of AGENT_STATES) {
    const reaction = agentReaction(state);
    assert.ok(reaction, state + " 应该有映射");
    assert.equal(reaction.state, state);
  }
});

test("case and whitespace are ignored", () => {
  assert.equal(normalizeAgentState("  CODING "), "coding");
  assert.equal(normalizeAgentState("Done"), "done");
});

test("common aliases resolve", () => {
  assert.equal(normalizeAgentState("write"), "coding");
  assert.equal(normalizeAgentState("exec"), "running");
  assert.equal(normalizeAgentState("failed"), "error");
  assert.equal(normalizeAgentState("completed"), "done");
  assert.equal(normalizeAgentState("confirm"), "waiting");
});

test("unknown or empty states are null instead of throwing", () => {
  assert.equal(agentReaction("nope"), null);
  assert.equal(agentReaction(""), null);
  assert.equal(agentReaction(null), null);
  assert.equal(agentReaction(undefined), null);
  assert.equal(normalizeAgentState(42), null);
});

test("high-frequency states do not carry actions", () => {
  // coding / running 会被高频上报，配动作会一直打断当前动作
  assert.equal(AGENT_REACTIONS.coding.action, null);
  assert.equal(AGENT_REACTIONS.running.action, null);
  assert.equal(AGENT_REACTIONS.idle.action, null);
});

test("terminal states carry both an action and a line", () => {
  for (const state of ["error", "done", "waiting"]) {
    assert.ok(AGENT_REACTIONS[state].action, state + " 应该有动作");
    assert.ok(AGENT_REACTIONS[state].line, state + " 应该有台词");
  }
});
