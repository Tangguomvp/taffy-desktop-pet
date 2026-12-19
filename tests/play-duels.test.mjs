import assert from "node:assert/strict";
import test from "node:test";
import { memoryGoal, memoryTurn, rpsGoal, rpsTurn } from "../renderer/play-duels.mjs";

const first = () => 0;
const last = () => 0.999;
const hands = ["rock", "scissors", "paper"];
const stepMemory = (state, event) => memoryTurn(state, event, first);
const stepRps = (state, event) => rpsTurn(state, event, first);

function watch(state) {
  for (let i = 0; i < state.sequence.length; i++) {
    assert.equal(state.phase, "watch");
    assert.equal(state.index, i);
    assert.equal(state, stepMemory(state, "primary"));
    assert.equal(state, stepMemory(state, state.sequence[i]));
    state = stepMemory(state, "tick");
  }
  assert.equal(state.phase, "answer");
  assert.deepEqual(state.answers, []);
  return state;
}

test("默契记忆保留原顺序，逐关加长，不重复相邻手势，四关得满分", () => {
  let state = memoryTurn();
  let sequence = [];
  for (let n = 2; n <= 5; n++) {
    state = memoryTurn(state, "primary", n % 2 ? last : first);
    assert.equal(state.sequence.length, n);
    assert.deepEqual(state.sequence.slice(0, sequence.length), sequence);
    sequence = state.sequence;
    assert.ok(sequence.every((move, i) => move !== sequence[i - 1]));
    state = sequence.reduce(stepMemory, watch(state));
    assert.equal(state.score, (n - 1) * 25);
    assert.equal(state.phase, n === 5 ? "done" : "passed");
    assert.equal(state, stepMemory(state, sequence[0]));
  }
  assert.equal(state.result.won, true);
  assert.equal(state.result.score, 100);
  assert.equal(state, stepMemory(state, "primary"));
});

test("失焦暂停，继续从第一步演示，主动重看只清空本关输入", () => {
  const start = stepMemory(memoryTurn(), "primary");
  const paused = stepMemory(stepMemory(start, "tick"), "blur");
  assert.equal(paused.phase, "paused");
  for (const event of ["blur", "tick", ...start.sequence]) assert.equal(paused, stepMemory(paused, event));
  const viewing = memoryTurn(paused, "primary", last);
  assert.deepEqual(viewing, start);
  const partial = stepMemory(watch(viewing), start.sequence[0]);
  assert.equal(partial.answers.length, 1);
  assert.equal(partial, stepMemory(partial, "blur"));
  assert.equal(partial, stepMemory(partial, "rock"));
  assert.deepEqual(memoryTurn(partial, "primary", last), start);
});

test("走错一步可重试一次，下一关再错以已过关数结算", () => {
  const start = stepMemory(memoryTurn(), "primary");
  const miss = stepMemory(watch(start), start.sequence[1]);
  assert.equal(miss.phase, "retry");
  assert.equal(miss.retries, 0);
  assert.equal(stepMemory(miss, "wave"), miss);
  const replay = memoryTurn(miss, "primary", last);
  assert.deepEqual(replay.sequence, start.sequence);
  const passed = replay.sequence.reduce(stepMemory, watch(replay));
  const next = watch(stepMemory(passed, "primary"));
  const wrong = next.sequence[0];
  const lost = stepMemory(stepMemory(next, wrong), wrong);
  assert.equal(lost.phase, "done");
  assert.equal(lost.result.won, false);
  assert.equal(lost.result.score, 25);
  assert.match(lost.result.summary, /第 2 步/);
  assert.equal(stepMemory(lost, "primary"), lost);
});

test("记忆难度决定演示节拍和全局重试次数，重看不消耗重试", () => {
  assert.deepEqual(memoryTurn(undefined, "init", first, "unknown"), memoryTurn());
  for (const [level, demoMs, retries] of [["easy", 1650, 2], ["normal", 1280, 1], ["hard", 950, 0]]) {
    let state = memoryTurn(undefined, "init", first, level);
    assert.equal(memoryGoal(level), retries ? `4 关 · ${retries} 次重试` : "4 关 · 不可重试");
    for (let left = retries; left >= 0; left--) {
      state = watch(stepMemory(state, "primary"));
      state = watch(stepMemory(state, "primary"));
      assert.equal(state.retries, left);
      assert.equal(state.demoMs, demoMs);
      state = stepMemory(state, state.sequence[1]);
      assert.equal(state.phase, left ? "retry" : "done");
    }
    assert.equal(state.result.won, false);
  }
});

test("猜拳的九种出拳组合判定正确，倒计时锁定双方，重复揭晓不改变分数", () => {
  const outcomes = [["tie", "loss", "win"], ["win", "tie", "loss"], ["loss", "win", "tie"]];
  for (const [i, opponent] of hands.entries()) {
    const start = rpsTurn(undefined, "init", () => (i + 0.5) / 3);
    assert.equal(start.opponent, opponent);
    for (const [j, move] of hands.entries()) {
      const locked = stepRps(start, move);
      assert.equal(locked.phase, "locked");
      assert.equal(locked.opponent, opponent);
      for (const event of [...hands, "primary"]) assert.equal(locked, stepRps(locked, event));
      const revealed = stepRps(locked, "tick");
      assert.equal(revealed.outcome, outcomes[i][j]);
      assert.equal(revealed.player, Number(outcomes[i][j] === "win"));
      assert.equal(revealed.pet, Number(outcomes[i][j] === "loss"));
      assert.equal(revealed.phase, "revealed");
      assert.equal(stepRps(revealed, "tick"), revealed);
    }
  }
});

test("猜拳失焦后双方出拳不变，平局加赛，先赢两局才结束", () => {
  const start = stepRps(undefined, "init");
  const locked = stepRps(start, "rock");
  const paused = stepRps(locked, "blur");
  assert.equal(paused.phase, "paused");
  assert.equal(stepRps(paused, "tick"), paused);
  assert.equal(stepRps(paused, "scissors"), paused);
  assert.deepEqual(rpsTurn(paused, "primary", last), locked);
  const tie = stepRps(locked, "tick");
  assert.equal(tie.player + tie.pet, 0);
  for (const [move, won, score] of [["paper", true, 2], ["scissors", false, 1]]) {
    const end = ["paper", "scissors", "rock", move].reduce(
      (state, hand) => ["primary", hand, "tick"].reduce(stepRps, state), tie);
    assert.equal(end.round, 5);
    assert.equal(end.phase, "done");
    assert.equal(end.result.won, won);
    assert.equal(end.result.score, score);
    assert.match(end.result.summary, /2 局平手/);
    for (const event of ["tick", "primary", ...hands]) assert.equal(stepRps(end, event), end);
  }
});

test("轻松猜拳每局提前排除一手，提示真实且两胜结束", () => {
  assert.deepEqual(rpsTurn(undefined, "init", first, "unknown"), rpsTurn(undefined, "init", first));
  assert.match(rpsGoal("easy"), /提示/);
  for (const random of [first, () => .5, last]) {
    let state = rpsTurn(undefined, "init", random, "easy");
    for (let i = 0; i < 2; i++) {
      assert.ok(hands.includes(state.excluded));
      assert.notEqual(state.excluded, state.opponent);
      const win = hands[(hands.indexOf(state.opponent) + 2) % 3];
      state = stepRps(stepRps(state, win), "tick");
      if (!i) state = rpsTurn(state, "primary", random);
    }
    assert.equal(state.result.won, true);
  }
});

test("挑战猜拳会尝试克制上一手，出拳前锁定选择，三胜结束", () => {
  assert.match(rpsGoal("hard"), /三局/);
  let state = rpsTurn(undefined, "init", first, "hard");
  for (const [index, winningMove] of ["paper", "rock", "scissors"].entries()) {
    assert.equal(state.excluded, null);
    assert.equal(state.opponent, hands[index]);
    const opponent = state.opponent;
    state = rpsTurn(state, winningMove, last);
    assert.equal(state.opponent, opponent);
    state = stepRps(state, "tick");
    assert.equal(state.player, index + 1);
    if (index < 2) {
      assert.equal(state.phase, "revealed");
      state = stepRps(state, "primary");
    }
  }
  assert.equal(state.result.score, 3);
  assert.equal(state.result.won, true);
  // 预判并非必然。未触发时双方与标准档一样独立选手势。
  state = rpsTurn(undefined, "init", first, "hard");
  state = ["paper", "tick"].reduce(stepRps, state);
  assert.equal(rpsTurn(state, "primary", last).opponent, "paper");
});
