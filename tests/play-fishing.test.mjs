import test from "node:test";
import assert from "node:assert/strict";
import { createFishing, fishingGoal, fishingTurn } from "../renderer/play-fishing.mjs";

const roll = () => .2;
const turn = (state, event) => fishingTurn(state, event, roll);
const begin = difficulty => turn(createFishing(difficulty, roll), "reel");

function play(difficulty, catches) {
  let state = begin(difficulty);
  for (let round = 1; round <= 6; round++) {
    assert.equal(state.round, round);
    assert.equal(state.phase, "wait");
    state = turn(state, "tick");
    assert.equal(state.phase, "bite");
    state = turn(state, round <= catches ? "reel" : "tick");
    assert.equal(state.phase, round <= catches ? "hit" : "miss");
    assert.equal(turn(state, "reel"), state);
    assert.equal(state.result, undefined);
    state = turn(state, "tick");
  }
  assert.equal(state.phase, "done");
  for (const input of ["reel", "tick", "pause"]) assert.equal(turn(state, input), state);
  return state.result;
}

test("三档钓鱼提示、目标与咬钩时长一致，只在第六竿结算一次", () => {
  for (const [difficulty, goal, duration] of [["easy", 3, 1600], ["normal", 4, 1100], ["hard", 5, 760]]) {
    const first = begin(difficulty);
    assert.equal(fishingGoal(difficulty), `6 竿 · 钓到 ${goal} 条`);
    assert.equal(first.goal, goal);
    assert.equal(turn(first, "tick").delay, duration);
    assert.equal(play(difficulty, goal - 1).won, false);
    assert.equal(play(difficulty, goal).won, true);
    assert.equal(play(difficulty, 6).score, 84);
  }
  assert.deepEqual(begin("constructor"), begin("normal"));
  assert.deepEqual(begin(), begin("normal"));
});

test("锦鲤在前后半场各出现一次，连钓加分，提前收竿和超时均中断连钓", () => {
  assert.deepEqual(createFishing("hard", roll).koi, [2, 5]);
  assert.deepEqual(createFishing("easy", () => .97).koi, [3, 6]);
  const first = turn(turn(begin(), "tick"), "reel");
  assert.equal(first.score, 10);
  const second = turn(turn(turn(first, "tick"), "tick"), "reel");
  assert.equal(second.streak, 2);
  assert.equal(second.gain, 16);
  const cast = turn(second, "tick");
  const early = turn(cast, "reel");
  const late = turn(turn(cast, "tick"), "tick");
  assert.equal(early.early, true);
  assert.equal(late.early, false);
  for (const miss of [early, late]) {
    assert.equal(miss.streak, 0);
    assert.equal(miss.best, 2);
    assert.equal(miss.caught, 2);
    const next = turn(turn(turn(miss, "tick"), "tick"), "reel");
    assert.equal(next.score, 36);
  }
});

test("切换窗口可以重新抛当前竿，暂停时不消耗时间，已结算的鱼不重复奖励", () => {
  const initial = begin();
  const biting = turn(initial, "tick");
  for (const state of [initial, biting]) {
    const paused = turn(state, "pause");
    assert.equal(paused.phase, "paused");
    assert.equal(turn(paused, "tick"), paused);
    assert.equal(turn(paused, "pause"), paused);
    const resumed = turn(paused, "reel");
    assert.equal(resumed.phase, "wait");
    assert.equal(resumed.round, 1);
    assert.equal(resumed.caught, 0);
    assert.deepEqual(resumed.koi, state.koi);
  }
  for (const settled of [turn(biting, "reel"), turn(biting, "tick")]) {
    const resumed = turn(turn(settled, "pause"), "reel");
    assert.equal(resumed.round, 2);
    assert.equal(resumed.score, settled.score);
    assert.equal(resumed.caught, settled.caught);
  }
});
