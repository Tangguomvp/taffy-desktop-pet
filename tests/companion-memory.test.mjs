import test from "node:test";
import assert from "node:assert/strict";
import { actionById } from "../renderer/actions.mjs";
import { advance, parseSave, SAVE_KEY } from "../renderer/play-state.mjs";
import { clearMemories, gameEvent, MEMORY_KEY, readMemories, remember } from "../renderer/companion-memory.mjs";

function fixture(memoryMode = "daily") {
  const data = new Map([[SAVE_KEY, "养成存档"]]);
  const storage = {
    getItem: key => data.get(key) ?? null, setItem: (key,value) => data.set(key,value),
    removeItem: key => data.delete(key),
  };
  return {
    data, storage, read: () => readMemories(storage),
    add: (type, detail, day = 1) => remember(type, { memories: true, memoryMode }, detail,
      { storage, now: new Date(2026, 0, day, 0, 1) }),
  };
}

test("本地日期去重，跨日和离开多日都只算一次，首次回抱和牵手可重播", () => {
  const { add, read } = fixture("milestones");
  assert.equal(add("day").entry.date, "2026-01-01");
  assert.equal(add("day"), null);
  assert.equal(add("hold").entry.id, "hold");
  assert.equal(add("hug").entry.id, "hug");
  assert.equal(add("hug", { requested: true }).entry.id, "returnedHug");
  assert.equal(add("hug", { requested: true }).entry, null);
  assert.equal(read().entries[0].id, "returnedHug");
  assert.ok(add("day", {}, 12).line.includes("2 天"));
  add("day", {}, 11);
  assert.equal(read().days, 2);
  assert.equal(read().counts.hug, 3);
  assert.equal(read().entries.length, 4);
  for (const entry of read().entries) assert.ok(actionById(entry.action));
});

test("首次抱抱即回应邀请时只记一次，回忆册小记按日合并，最多 30 天并长期保留里程碑", () => {
  const { add, read } = fixture();
  add("hug", { requested: true });
  add("hug");
  assert.ok(!read().entries.some(e => e.id === "hug"));
  const today = read().entries.filter(e => e.id.startsWith("daily-"));
  assert.equal(today.length, 1);
  assert.match(today[0].line, /2 次/);
  for (let day = 2; day <= 50; day++) add("head", {}, day);
  const {entries, days} = read();
  assert.equal(entries.filter(e => e.id.startsWith("daily-")).length, 30);
  assert.equal(days, 50);
  for (const id of ["day7", "day30", "returnedHug"]) assert.ok(entries.some(e => e.id === id));
  assert.equal(new Set(entries.map(e => e.id)).size, entries.length);
});

test("近期偏好和累计偏好可不同，内置服装与游戏记录会触发回想台词", () => {
  const { add, read } = fixture();
  add("head");
  assert.equal(read().favoriteWish, "");
  for (let i = 0; i < 8; i++) add("head");
  assert.ok(add("head").line);
  for (let i = 0; i < 5; i++) add("feed");
  assert.equal(read().favorite, "摸头");
  assert.equal(read().favoriteWish, "feed");
  for (let i = 0; i < 2; i++) add("outfit", { outfit: "maid" });
  assert.ok(add("outfit", { outfit: "maid" }).line.includes("洛丽塔女仆"));
  for (let i = 0; i < 4; i++) add("game", { game: "stars" });
  const win = add("game", { game: "stars", won: true });
  assert.ok(win.line.includes("接星星"));
  assert.equal(win.entry.id, "win-stars");
  assert.equal(read().favoriteGameId, "stars");
  assert.equal(read().favoriteOutfit, "洛丽塔女仆");
});

test("存储事件只识别一次真实结算，不把投喂、重置或整份存档导入当成游戏", () => {
  const start = parseSave();
  const first = advance(start, "stars", { won:true, score:20 }).state;
  const second = advance(first, "stars", { won:false, score:0 }).state;
  assert.deepEqual(gameEvent(null, JSON.stringify(first)), { type:"game", game:"stars", won:true });
  assert.deepEqual(gameEvent(first, second), { type:"game", game:"stars", won:false });
  for (const pair of [[first, null], [start, second], [start, advance(start, "feed").state],
      [first, first], [start, advance(first, "rps", { won:true }).state]]) {
    assert.equal(gameEvent(...pair), null);
  }
});

test("关闭、清空或存储损坏时不触碰原养成存档，不写入对话及外部文件名", () => {
  const { storage, add, read, data } = fixture();
  assert.equal(remember("head", { memories:false }, {}, { storage }), null);
  assert.equal(add("outfit", { outfit: "private/path" }), null);
  assert.equal(add("game", { game: "__proto__" }), null);
  assert.equal(add("chat", { line: "private" }), null);
  assert.ok(!data.has(MEMORY_KEY));
  data.set(MEMORY_KEY, "{");
  assert.deepEqual(read().entries, []);
  add("hold", { line: "private", path: "private" });
  assert.ok(!data.get(MEMORY_KEY).includes("private"));
  assert.equal(clearMemories(storage), true);
  assert.deepEqual([...data], [[SAVE_KEY, "养成存档"]]);
  assert.equal(read().days, 0);
  assert.equal(clearMemories({}), false);
  assert.equal(remember("hug", { memories: true }, {}, { storage:{} }), null);
});
