import test from "node:test";
import assert from "node:assert/strict";
import { actionById } from "../renderer/actions.mjs";
import {
  BADGES, LEVELS, SAVE_KEY, advance, createStrokeTracker, earned, interact,
  levelOf, parseSave, reaction, readSave, totalGames,
} from "../renderer/play-state.mjs";

const ids = badges => badges.map(([id]) => id);
const blankGame = { plays: 0, wins: 0, best: 0 };
const loss = { score: 0, won: false };

test("空存档或损坏存档回到初始值，局部异常只修复受损字段", () => {
  const fresh = {
    bond: 0, snacks: 3, pats: 0, feeds: 0, lastCare: 0,
    stars: blankGame, memory: blankGame, rps: blankGame, fishing: blankGame, rhythm: blankGame,
  };
  for (const raw of [null, "", "{", "null", "42", "[]"]) assert.deepEqual(parseSave(raw), fresh);
  const partial = parseSave(JSON.stringify({
    bond: 18, snacks: 0, pats: 2.5, feeds: -1, lastCare: Number.MAX_SAFE_INTEGER + 1,
    stars: { plays: 2, wins: 7, best: 13 },
    memory: { plays: "2", wins: 2, best: -1 }, extra: "ignored",
  }));
  assert.deepEqual(partial, { ...fresh, bond: 18, snacks: 0, stars: { plays: 2, wins: 2, best: 13 } });
  assert.deepEqual(parseSave(JSON.stringify(partial)), partial);
});

test("摸头、戳一戳和投喂共享冷却，失败不扣鱼干，不刷新时间", () => {
  const first = advance(parseSave(), "head", null, 1000);
  assert.equal(first.state.pats, 1);
  assert.equal(first.bond, 1);
  assert.equal(first.snacks, 0);
  const blocked = advance(first.state, "feed", null, 2799);
  assert.ok(blocked.reason);
  assert.equal(blocked.state, first.state);
  const fed = advance(blocked.state, "feed", null, 2800);
  assert.deepEqual(ids(fed.badges), ["fish"]);
  assert.equal(fed.snacks, -1);
  assert.equal(fed.state.snacks, 2);
  assert.equal(fed.state.feeds, 1);
  assert.equal(fed.bond, 3);
  const poke = advance(fed.state, "body", null, 4600);
  assert.deepEqual(poke.state, { ...fed.state, bond: 5, lastCare: 4600 });
  assert.equal(poke.unlock, null);
  assert.throws(() => advance(poke.state, "toString"), RangeError);
});

test("鱼干吃完可通过一局游戏补充，补充后可再喂，徽章只发一次", () => {
  let state = parseSave();
  for (let i = 1; i <= 3; i++) state = advance(state, "feed", null, i * 2000).state;
  const empty = advance(state, "feed", null, 8000);
  assert.ok(empty.reason);
  assert.equal(empty.state, state);
  assert.equal(empty.state.snacks, 0);
  const round = advance(empty.state, "memory", loss);
  assert.equal(round.snacks, 1);
  const fed = advance(round.state, "feed", null, 8000);
  assert.equal(fed.state.feeds, 4);
  assert.equal(fed.state.snacks, 0);
  assert.deepEqual(fed.badges, []);
});

test("五款游戏各自保留最高分，按胜负给奖励，平纪录或较低分不会覆盖", () => {
  for (const [game, score] of [["stars", 26], ["memory", 100], ["rps", 2], ["fishing", 50], ["rhythm", 90]]) {
    const fresh = parseSave();
    const win = advance(fresh, game, { score, won: true });
    assert.deepEqual(fresh, parseSave());
    assert.deepEqual(win.state[game], { plays: 1, wins: 1, best: score });
    assert.equal(win.record, true);
    assert.equal(win.bond, 6);
    assert.equal(win.snacks, 2);
    const tie = advance(win.state, game, { score, won: true });
    assert.equal(tie.record, false);
    const lost = advance(tie.state, game, loss);
    assert.equal(lost.record, false);
    assert.equal(lost.bond, 3);
    assert.equal(lost.snacks, 1);
    assert.deepEqual(lost.state[game], { plays: 3, wins: 2, best: score });
    assert.equal(totalGames(lost.state), 3);
    assert.equal(lost.state.lastCare, 0);
  }
  const partial = advance(parseSave(), "memory", { score: 50, won: false });
  assert.equal(partial.record, true);
  assert.deepEqual(partial.badges, []);
});

test("亲密度越过门槛才提示解锁，全部组合动作及互动回复都能播放", t => {
  for (const [i, level] of LEVELS.entries()) {
    if (i === 0) continue;
    const state = { ...parseSave(), bond: level.at - 1 };
    assert.equal(levelOf(state), i - 1);
    const unlocked = advance(state, "head", null, 2000);
    assert.equal(levelOf(unlocked.state), i);
    assert.equal(unlocked.unlock, level);
    assert.equal(advance(unlocked.state, "body", null, 4000).unlock, null);
    assert.ok(level.steps.length >= 2);
    for (const [id, phrase] of level.steps) {
      assert.ok(actionById(id), id);
      assert.ok(phrase.trim());
    }
  }
  let value;
  t.mock.method(Math, "random", () => value);
  for (const type of ["head", "body", "feed"]) {
    const actions = new Set();
    let previous;
    for (value of [0, 0, 0.999, 0.999]) {
      const [id, phrase] = reaction(type);
      assert.ok(actionById(id), id);
      assert.ok(phrase.trim());
      assert.notEqual(previous, id);
      actions.add(id);
      previous = id;
    }
    assert.equal(actions.size, 3);
  }
});

test("摸头、游戏胜利、全能、亲密度和累计场次徽章均在达到目标时发放一次", () => {
  let state = parseSave();
  const gained = [];
  function apply(type, result, now) {
    const update = advance(state, type, result, now);
    state = update.state;
    const badges = ids(update.badges);
    gained.push(...badges);
    return badges;
  }
  for (let n = 1; n <= 6; n++) assert.deepEqual(apply("head", null, n * 2000), n === 5 ? ["paw"] : []);
  assert.deepEqual(apply("feed", null, 14000), ["fish"]);
  assert.deepEqual(apply("stars", { won: true, score: 22 }), ["star"]);
  assert.deepEqual(apply("memory", { won: true, score: 100 }), ["cards"]);
  assert.deepEqual(apply("rps", loss), ["game"]);
  assert.deepEqual(apply("rps", { won: true, score: 2 }), ["cup"]);
  assert.equal(state.bond, 30);
  assert.deepEqual(apply("stars", { won: true, score: 23 }), ["heart"]);
  for (let n = 6; n <= 11; n++) assert.deepEqual(apply("stars", loss), n === 10 ? ["ribbon"] : []);
  assert.deepEqual(apply("fishing", { won: true, score: 50 }), ["fishing"]);
  assert.deepEqual(apply("rhythm", { won: true, score: 90 }), ["rhythm"]);
  assert.deepEqual(gained.sort(), ids(BADGES).sort());
  assert.deepEqual(earned(parseSave(JSON.stringify(state))), BADGES);
});

test("共享存档每次重读，只有成功互动或对局结算才写入", t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let raw = null;
  let writes = 0;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem(key) { assert.equal(key, SAVE_KEY); return raw; },
    setItem(key, value) { assert.equal(key, SAVE_KEY); raw = value; writes++; },
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  });
  t.mock.method(Date, "now", () => 10000);
  assert.deepEqual(readSave(), parseSave());
  assert.equal(writes, 0);
  const update = interact("head");
  assert.equal(writes, 1);
  assert.deepEqual(readSave(), update.state);
  assert.ok(interact("feed").reason);
  assert.equal(writes, 1);
  raw = JSON.stringify({ ...update.state, snacks: 9 });
  const round = interact("rps", loss);
  assert.equal(round.state.snacks, 10);
  assert.equal(writes, 2);
  assert.deepEqual(readSave(), round.state);
});

function path(track, xs, start = 100, step = 100) {
  return xs.map((x, i) => track(x, start + i * step));
}

test("轻抚的第一个采样时间为 0 毫秒时也保留第一段位移", () => {
  const track = createStrokeTracker();
  assert.deepEqual(path(track, [0, .6, 0, .6], 0), [false, false, false, true]);
});

test("头部轻抚左右两个方向均可触发，需要两次足够大的反向移动", () => {
  for (const sign of [1, -1]) {
    const xs = [0, .25, .42, .28, 0, .15, .42].map(x => sign * x);
    assert.deepEqual(path(createStrokeTracker(), xs), [false, false, false, false, false, false, true]);
  }
});

test("轻抚过滤路过、小范围抖动、仅一次折返及经过头部区域外的轨迹", () => {
  for (const xs of [
    [-.9, -.3, .2, .8],
    [0, .41, 0, .4, .2, 0, .3],
    [-.7, 0, .7, -.6, -.7],
    [0, .5, 0, null, .5, 0, .5],
  ]) assert.ok(!path(createStrokeTracker(), xs).some(Boolean));
});

test("轻抚超过单次停顿或总时长限制后从头计算，成功后冷却四秒", () => {
  const xs = [0, .6, 0, .6];
  assert.equal(path(createStrokeTracker(), xs, 100, 700).at(-1), true);
  const gap = createStrokeTracker();
  path(gap, xs.slice(0, 3));
  assert.equal(gap(.6, 1001), false);
  const slow = createStrokeTracker();
  path(slow, [0, .6, .4, 0], 100, 600);
  assert.equal(slow(.6, 2401), false);
  const track = createStrokeTracker();
  assert.equal(path(track, xs).at(-1), true);
  assert.ok(!path(track, xs, 4099).some(Boolean));
  assert.deepEqual(path(track, xs, 4400), [false, false, false, true]);
});
