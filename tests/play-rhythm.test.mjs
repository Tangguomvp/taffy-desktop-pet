import test from "node:test";
import assert from "node:assert/strict";
import { createRhythm, rhythmGoal, stepRhythm } from "../renderer/play-rhythm.mjs";

const levels = ["easy", "normal", "hard"];
const play = difficulty => ({ ...createRhythm(difficulty), phase: "playing" });

test("猫爪节拍的三档目标、速度和判定宽度与入口一致", () => {
  let previous;
  for (const difficulty of levels) {
    const game = createRhythm(difficulty);
    assert.equal(rhythmGoal(difficulty), `${game.count} 拍 · 命中 ${game.goal} 拍`);
    assert.ok(game.tolerance * 2 < game.period);
    assert.ok(game.goal > 0 && game.goal <= game.count);
    if (previous) {
      assert.ok(game.period < previous.period && game.tolerance < previous.tolerance);
      assert.ok(game.goal / game.count > previous.goal / previous.count);
    }
    previous = game;
  }
  assert.equal(rhythmGoal("toString"), rhythmGoal("normal"));
  assert.equal(rhythmGoal(), "28 拍 · 命中 20 拍");
});

test("猫爪节拍每三拍覆盖三条轨道，首尾相接处不用重复按键", () => {
  for (const difficulty of levels) {
    for (const random of [() => 0, () => .5, () => .9999]) {
      const { notes, count, period } = createRhythm(difficulty, random);
      assert.equal(notes.length, count);
      for (const [i, note] of notes.entries()) {
        assert.equal(note.time, (i + 3) * period);
        assert.notEqual(note.lane, notes[i - 1]?.lane);
        if (i % 3 === 2) {
          const lanes = notes.slice(i - 2, i + 1).map(x => x.lane);
          assert.deepEqual(lanes.sort(), [0, 1, 2]);
        }
      }
    }
  }
});

test("猫爪节拍完美演奏每四拍加分，结束后不重复结算", () => {
  for (const difficulty of levels) {
    const game = play(difficulty);
    for (const [i, note] of game.notes.entries()) {
      const events = stepRhythm(game, note.time - game.time, note.lane);
      assert.equal(events.length, 1);
      assert.ok(events[0].perfect);
      assert.equal(events[0].points, (i + 1) % 4 ? 5 : 8);
      assert.deepEqual(stepRhythm(game, 0, note.lane), []);
    }
    assert.equal(game.best, game.count);
    assert.equal(game.perfect, game.count);
    const [end] = stepRhythm(game, 1);
    assert.equal(end.type, "finish");
    assert.equal(end.result.won, true);
    assert.equal(end.result.score, game.count * 5 + Math.floor(game.count / 4) * 3);
    assert.equal(game.phase, "done");
    assert.deepEqual(stepRhythm(game, 90, 0), []);
  }
});

test("猫爪节拍提前按不误判，按错轨道和漏拍中断连击，跳帧后仍按当前拍计分", () => {
  const game = play("normal");
  const [first, second, , fourth] = game.notes;
  assert.deepEqual(stepRhythm(game, first.time - game.tolerance - .05, first.lane), []);
  const [good] = stepRhythm(game, .06, first.lane);
  assert.equal(good.points, 3);
  assert.equal(game.combo, 1);
  const [wrong] = stepRhythm(game, second.time - game.time, (second.lane + 1) % 3);
  assert.equal(wrong.type, "miss");
  assert.equal(game.combo, 0);
  assert.deepEqual(stepRhythm(game, 0, second.lane), []);
  const events = stepRhythm(game, fourth.time - game.time, fourth.lane);
  assert.deepEqual(events.map(e => e.type), ["miss", "hit"]);
  assert.equal(game.best, 1);
  assert.equal(game.next, 4);
  assert.equal(game.hits, 2);
});

test("猫爪节拍以命中数过关，分数和连击不替代目标", () => {
  for (const difficulty of levels) {
    for (const offset of [-1, 0]) {
      const game = play(difficulty);
      for (const note of game.notes.slice(0, game.goal + offset)) {
        stepRhythm(game, note.time - game.time, note.lane);
      }
      const events = stepRhythm(game, 40);
      assert.equal(events.at(-1).result.won, offset === 0);
      assert.equal(events.length, game.count - game.goal - offset + 1);
    }
  }
});

test("猫爪节拍待机和暂停都冻结时间、轨道和得分", () => {
  const game = createRhythm("easy");
  for (const phase of ["ready", "paused"]) {
    game.phase = phase;
    const previous = structuredClone(game);
    assert.deepEqual(stepRhythm(game, 80, 1), []);
    assert.deepEqual(game, previous);
  }
  game.phase = "playing";
  assert.equal(stepRhythm(game, game.notes[0].time, game.notes[0].lane)[0].type, "hit");
});
