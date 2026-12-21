import test from "node:test";
import assert from "node:assert/strict";
import { clearWishes, noteWish, readWishes, WISH_KEY } from "../renderer/daily-wishes.mjs";

function fixture() {
  const data = new Map([["taffy-play-v1", "养成"], ["taffy-companion-memory-v1", "回忆"]]);
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const options = { dailyWishes: true, wishLevel: "normal" };
  const clock = { storage, now: new Date(2026, 11, 31, 23, 59) };
  return {
    data, storage, options,
    date: date => { clock.now = date; },
    read: () => readWishes(options, clock),
    add: type => noteWish(type, options, { text:"隐私", outfit:"私人路径" }, clock),
  };
}

test("关闭和仅查看不写记录，不把闲置、回放、聊天或被动飞吻计为心愿", () => {
  const { options, add, data, read } = fixture();
  assert.equal(read().total, 0);
  for (const type of ["day", "seat", "idle", "kiss", "replay", "chat", "__proto__", null]) {
    assert.equal(add(type), null);
  }
  options.dailyWishes = false;
  assert.equal(add("body"), null);
  assert.equal(data.has(WISH_KEY), false);
});

test("默认档需要真实的三次互动和两种玩法，同一日只盖章一次", () => {
  const { options, data, read, add } = fixture();
  for (let i = 0; i < 5; i++) assert.equal(add("body"), null);
  assert.deepEqual(read().goals.map(g => g.progress), [3, 1]);
  assert.match(add("outfit").line, /软软猫爪/);
  assert.equal(read().completed, true);
  assert.equal(read().total, 1);
  assert.equal(read().streak, 1);
  const stamped = data.get(WISH_KEY);
  assert.doesNotMatch(stamped, /隐私|私人路径/);
  for (const wishLevel of ["rich", "easy", "normal"]) {
    options.wishLevel = wishLevel;
    assert.equal(read().difficulty, "normal");
    assert.equal(add("head"), null);
    assert.equal(data.get(WISH_KEY), stamped);
  }
});

test("调整档位沿用进度，暂停记录不清空，降低难度仍需再互动一次", () => {
  const { options, read, add } = fixture();
  add("body");
  options.dailyWishes = false;
  options.wishLevel = "easy";
  add("head");
  assert.equal(read().total, 0);
  options.dailyWishes = true;
  assert.equal(read().goals[0].progress, 1);
  assert.equal(add("body").completed, true);
  assert.equal(read().total, 1);
});

test("画画与挥手能帮助达成心愿，重复玩法在种类中只记一次", () => {
  const { read, add } = fixture();
  add("draw");
  add("draw");
  assert.deepEqual(read().tried, ["画画"]);
  assert.equal(add("wave").completed, true);
  assert.deepEqual(read().tried, ["画画", "挥手"]);
});

test("丰富档的七种今日主题都能只靠轻点、摸头、换装完成，七天后贴纸循环", () => {
  const { options, date, add, read } = fixture();
  options.wishLevel = "rich";
  const rewards = [];
  for (let day = 1; day <= 8; day++) {
    date(new Date(2026, 2, day));
    for (const event of ["body", "head", "body", "outfit"]) assert.equal(add(event), null);
    rewards.push(add("body").line);
    assert.equal(read().total, day);
    assert.equal(read().streak, day);
    assert.equal(read().sticker, (day - 1) % 7);
  }
  assert.equal(new Set(rewards).size, 7);
  assert.equal(rewards[0], rewards[7]);
});

test("跨年午夜刷新目标，调回旧日期不重发，跳过一天仅中断连续计数", () => {
  const { options, date, read, add } = fixture();
  options.wishLevel = "easy";
  add("head");
  date(new Date(2027, 0, 1, 0, 0));
  assert.equal(read().completed, false);
  assert.equal(read().goals[0].progress, 0);
  assert.equal(add("body").completed, true);
  assert.equal(read().streak, 2);
  date(new Date(2026, 11, 31));
  assert.equal(read().paused, true);
  assert.equal(add("body"), null);
  date(new Date(2027, 0, 3));
  assert.equal(read().streak, 0);
  assert.equal(read().total, 2);
  assert.equal(add("photo").completed, true);
  assert.equal(read().streak, 1);
  assert.equal(read().total, 3);
});

test("清空只移除集章，损坏记录可恢复，存储不可用不误报盖章成功", () => {
  const { options, data, storage, read, add } = fixture();
  options.wishLevel = "easy";
  data.set(WISH_KEY, "{");
  assert.equal(read().total, 0);
  assert.equal(add("game").completed, true);
  assert.equal(clearWishes(storage), true);
  assert.deepEqual([...data.values()], ["养成", "回忆"]);
  assert.equal(read().total, 0);
  assert.equal(clearWishes({}), false);
  assert.equal(noteWish("head", options, {}, { storage:{} }), null);
});
