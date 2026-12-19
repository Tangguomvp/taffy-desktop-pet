import test from "node:test";
import assert from "node:assert/strict";
import { createStarGame, starsGoal, stepStars } from "../renderer/play-stars.mjs";

function playing(seed = 123, difficulty) {
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return { ...createStarGame(random, difficulty), phase: "playing" };
}

test("三档时间、目标、差分和实际结算一致，相同落点保持相同满分", () => {
  const baseline = playing();
  assert.deepEqual(playing(123, "normal"), baseline);
  assert.deepEqual(playing(123, "constructor"), baseline);
  for (const [level, seconds, target] of [["easy", 30, 20], ["normal", 25, 22], ["hard", 22, 34]]) {
    assert.equal(starsGoal(level), `${seconds} 秒 · 目标 ${target} 分`);
    const game = playing(123, level);
    assert.equal(game.drops.length, 39);
    for (const [i, drop] of game.drops.entries()) {
      assert.equal(drop.x, baseline.drops[i].x);
      assert.ok(Math.abs(drop.land / seconds - baseline.drops[i].land / 25) < 1e-8);
      stepStars(game, drop.land + .001 - game.time, { target: drop.x });
    }
    assert.equal(game.score, 65);
    assert.equal(game.phase, "playing");
    assert.equal(stepStars(game, seconds).at(-1).result.won, true);
    assert.equal(game.time, seconds);
    for (const score of [target - 1, target]) {
      const partial = { ...playing(123, level), score, drops: [] };
      assert.deepEqual(stepStars(partial, seconds - .01), []);
      const { result } = stepStars(partial, .02).at(-1);
      assert.equal(result.won, score === target);
      if (!result.won) assert.match(result.summary, /还差 1 分/);
    }
  }
});

test("接星星在 25 秒内逐渐加速，六个方向的爱心机会均等", () => {
  const { drops } = playing();
  assert.equal(drops.length, 39);
  assert.ok(drops[0].start > 0 && drops.at(-1).land < 25);
  const lane = drop => Math.round((drop.x - 45) / 66);
  for (let i = 0; i < drops.length; i++) {
    const drop = drops[i];
    assert.ok(drop.start < drop.land && drop.x >= 36 && drop.x <= 384);
    if (i > 0) {
      const prev = drops[i - 1];
      assert.ok(drop.land > prev.land && drop.start > prev.start);
      assert.ok(drop.land - drop.start < prev.land - prev.start);
      assert.ok(Math.abs(drop.x - prev.x) <= 800 * (drop.land - prev.land));
    }
    if (i % 6 === 5) assert.equal(new Set(drops.slice(i - 5, i + 1).map(lane)).size, 6);
  }
  const hearts = drops.filter(d => d.points === 3);
  assert.deepEqual(hearts.map(lane).sort(), [0, 1, 2, 3, 4, 5]);
});

test("未开始或暂停时输入、计时、判定全部冻结", () => {
  const game = createStarGame(() => .25);
  for (const phase of ["ready", "paused"]) {
    game.phase = phase;
    const before = structuredClone(game);
    assert.deepEqual(stepStars(game, 30, { target: 22 }), []);
    assert.deepEqual(game, before);
  }
});

test("方向键和指针有移动边界，跨帧时按抵达篮沿的时刻判定", () => {
  const game = playing();
  game.drops = [{ land: .05, x: 250, points: 1 }, { land: .3, x: 250, points: 1 }];
  const events = stepStars(game, .75, { direction: 1 });
  assert.deepEqual(events.map(e => e.type), ["catch", "miss"]);
  assert.equal(game.x, 377);
  stepStars(game, .1, { target: -10 });
  assert.equal(game.x, 277);
  stepStars(game, .5, { target: -10 });
  assert.equal(game.x, 43);
  stepStars(game, .1, { direction: -1 });
  assert.equal(game.x, 43);
});

test("第五颗爱心能叠加连击分，漏接会重置连击且保留最高记录", () => {
  const game = playing();
  game.drops = [1, 1, 1, 1, 3, 1, 1].map((points, i) => ({
    land: i + 1, x: i === 5 ? 300 : game.x, points,
  }));
  const events = stepStars(game, 8);
  assert.deepEqual(events.map(e => e.gained ?? 0), [1, 1, 1, 1, 5, 0, 1]);
  assert.equal(game.streak, 1);
  assert.equal(game.best, 5);
  assert.equal(game.catches, 6);
  assert.equal(game.score, 10);
});

test("追星全接共 65 分，达标事件和结算各触发一次", () => {
  const game = playing();
  const events = [];
  for (const drop of game.drops) {
    events.push(...stepStars(game, drop.land + .001 - game.time, { target: drop.x }));
  }
  assert.equal(game.catches, 39);
  assert.equal(game.score, 65);
  assert.equal(events.filter(e => e.reached).length, 1);
  assert.equal(game.phase, "playing");
  const finish = stepStars(game, 10);
  assert.equal(finish.length, 1);
  assert.deepEqual(finish[0], {
    type: "finish", result: { score: 65, won: true, summary: "接住 39 颗，最高 39 连击" },
  });
  assert.equal(game.time, 25);
  assert.deepEqual(stepStars(game, 10), []);
});

test("各难度停在原地不能过关，结算给出准确分差", () => {
  for (const level of ["easy", "normal", "hard"]) {
    for (let seed = 1; seed <= 12; seed++) {
      const game = playing(seed, level);
      for (let x = 43; x <= 377; x++) {
        const { result } = stepStars({ ...game, x }, game.limit).at(-1);
        assert.equal(result.won, false);
        assert.ok(result.summary.includes("还差 " + (game.goal - result.score) + " 分"));
      }
    }
  }
});
