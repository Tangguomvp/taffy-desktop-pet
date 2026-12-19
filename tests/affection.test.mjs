import test from "node:test";
import assert from "node:assert/strict";
import { actionById } from "../renderer/actions.mjs";
import { delayMs, kissChance, newWish, stride, thanks, visitClock } from "../renderer/affection.mjs";
import { advance, announceWish, isRequested, parseSave } from "../renderer/play-state.mjs";
import { sampleSpinMotion, sampleDanceMotion } from "../renderer/motion.mjs";
import { createVisits } from "../renderer/visit-controller.mjs";
import motion from "../window-motion.cjs";

const { advanceWithinWorkArea, approachDistance } = motion;
const save = (bond = 0, snacks = 3) => ({ ...parseSave(), bond, snacks });
const low = () => 0;
const high = () => .9999999;

test("转圈时视线先于肩膀回正，双臂停稳后回收，舞步双肩交替重拍", () => {
  assert.ok(sampleSpinMotion(.36).headY < 0);
  assert.ok(sampleSpinMotion(.62).headY > 0);
  assert.ok(sampleSpinMotion(.5).armLag > 0);
  assert.ok(sampleSpinMotion(.82).armLag < 0);
  let r = false, l = false;
  for (let i = 0; i <= 100; i++) {
    const p = sampleDanceMotion(i / 100);
    assert.ok(!(p.shoulderR && p.shoulderL));
    if (p.shoulderR > .04) r = true;
    if (p.shoulderL > .04) l = true;
  }
  assert.ok(r && l);
});

test("游乐屋只识别桌面当前未过期的同类心愿", t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map();
  Object.defineProperty(globalThis,"localStorage",{ configurable:true, value:{
    getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,v), removeItem:k=>store.delete(k),
  }});
  t.after(()=>{ if (old) Object.defineProperty(globalThis,"localStorage",old); else delete globalThis.localStorage; });
  let time=100;
  t.mock.method(Date,"now",()=>time);
  announceWish({type:"head",wait:14000});
  assert.ok(isRequested("head"));
  assert.equal(isRequested("feed"),false);
  time+=14000;
  assert.equal(isRequested("head"),false);
  announceWish({type:"feed",wait:14000});
  announceWish(null);
  assert.equal(isRequested("feed"),false);
  assert.equal(store.size,0);
});

test("五档亲密度逐档缩短来访间隔，给回应留出更长时间", () => {
  const levels = [0, 6, 18, 36, 60];
  const gaps = [[95, 135], [80, 113], [65, 95], [54, 78], [42, 63]];
  for (const [tier, bond] of levels.entries()) {
    const state = save(bond);
    assert.equal(delayMs(state, low), gaps[tier][0] * 1000);
    assert.equal(delayMs(state, high), gaps[tier][1] * 1000);
    assert.equal(delayMs(state, () => .5), (gaps[tier][0] + gaps[tier][1]) * 500);
    const wish = newWish(state, null, "head", low);
    assert.equal(wish.wait, 14000 + tier * 1800);
    assert.equal(wish.tier, tier);
    if (tier) assert.ok(delayMs(save(bond - 1), low) > delayMs(state, low));
  }
  assert.equal(delayMs(save(999), low), delayMs(save(60), low));
});

test("鱼干库存、上次心愿和亲密度决定请求与回应动作", () => {
  const feed = newWish(save(), null, null, low);
  assert.equal(feed.type, "feed");
  assert.equal(feed.pose, "askFish");
  const head = newWish(save(), feed, null, low);
  assert.equal(head.type, "head");
  assert.equal(head.pose, "askPat");
  assert.notEqual(newWish(save(), head, "head", low).line, head.line);
  assert.equal(newWish(save(), null, null, high).type, "head");
  for (const request of [null, "feed"]) {
    assert.equal(newWish(save(60, 0), null, request, low).type, "head");
  }
  for (const wish of [head, feed]) {
    assert.ok(actionById(wish.pose));
    assert.equal(thanks(wish, low)[0], "careJoy");
    const close = { ...wish, tier: 4 };
    assert.equal(thanks(close, high)[0], "careJoy");
    assert.equal(thanks(close, low)[0], wish.type === "feed" ? "singleHeart" : "doubleHeart");
  }
});

test("同档重复互动不会反复重置闹钟，升级会更新间隔，忙碌和临睡前都不打扰", () => {
  const clock = visitClock(low);
  assert.equal(clock.due, Infinity);
  clock.arm(0, save());
  clock.arm(1000, save(5));
  assert.equal(clock.due, 95000);
  clock.arm(2000, save(60));
  assert.equal(clock.due, 44000);
  assert.equal(clock.ready(43999, 40000, false), false);
  assert.equal(clock.ready(44000, 16000, false), true);
  assert.equal(clock.ready(44000, 15999, false), false);
  assert.equal(clock.ready(44000, 40000, true), false);
  assert.equal(clock.ready(155000, 155000, false), false);
  clock.postpone(44000);
  assert.equal(clock.due, 58000);
  clock.stop(58000, 90000);
  clock.postpone(60000);
  assert.equal(clock.ready(160000, 40000, false), false);
  clock.arm(70000, save(60));
  assert.equal(clock.due, 148000);
});

const area = { x: -1600, y: 40, width: 1600, height: 860 };
const bounds = { x: -900, y: 530, width: 200, height: 310 };
test("只在同一块工作区靠近，给光标留距离，不拉回故意放在屏外的桌宠", () => {
  const dx = (x, y = 300, box = bounds) => approachDistance(box, area, { x, y });
  assert.equal(dx(-400), 310);
  assert.equal(dx(-1200), -310);
  assert.equal(dx(-1), 500); // 单次最多移动 2.5 个窗口宽
  assert.equal(dx(-681), 0); // 留出 90 px 后不足最小启动距离
  assert.equal(dx(-680), 30);
  assert.equal(dx(-1, 300, { ...bounds, x: -265 }), 65);
  assert.equal(dx(-1600, 300, { ...bounds, x: -1560 }), -40);
  assert.equal(dx(0), 0);
  assert.equal(dx(-1601), 0);
  assert.equal(dx(-1100, 39), 0);
  assert.equal(dx(-1100, 900), 0);
  assert.equal(dx(-500, 300, { ...bounds, x: -1601 }), 0);
  assert.equal(dx(-500, 300, { ...bounds, x: -199 }), 0);
  assert.equal(approachDistance(bounds, area, null), 0);
});

test("小跑按大小、步态和剩余距离调速，慢走的小数像素会累加", () => {
  assert.ok(stride(80, 560, 1, 300).step > stride(80, 560, 1, Infinity).step);
  assert.ok(stride(80, 560, 1, 300).step > stride(80, 560, 1, 10).step);
  assert.ok(stride(80, 560, 1, 300).step > stride(80, 280, 1, 300).step);
  assert.equal(stride(80, 560, 0, 300).step, 0);
  assert.equal(stride(120, 1120, 1, 300).step, 24);
  assert.equal(stride(120, 560, 1, 1).step, 1);
  let sum = 0, error = 0;
  for (let frame = 0; frame < 50; frame++) {
    const next = stride(20, 280, 1, Infinity, error);
    sum += next.step;
    error = next.error;
  }
  assert.ok(Math.abs(sum + error - 17) < 1e-8);
});

// 用与桌宠相同的计划、移动、提示和收起回调，按控制器的各阶段时间推进。
function fixture(plan = () => 0, random = low) {
  const f = { save: save(60), busy: false, plans: [], moves: [], prompts: [], stops: 0, hides: 0 };
  f.v = createVisits({
    read: () => f.save, random, blocked: () => f.busy,
    plan: (move, manual) => { f.plans.push([move, manual]); return plan(move, manual); },
    move: direction => f.moves.push(direction),
    stop: () => f.stops++, hide: () => f.hides++, prompt: wish => f.prompts.push(wish),
  });
  return f;
}

test("求抱和飞吻随亲密度逐档增多，两项可以独立加频或关闭", () => {
  // 等距采样，不依赖实际随机数。每档验证空库存也能抱抱，且不会要求喂鱼。
  function hugs(state, options) {
    let count = 0;
    for (let i = 0; i < 200; i++) {
      const wish = newWish(state, null, null, () => (i + .5) / 200, options);
      assert.notEqual(wish.type, "feed");
      if (wish.type === "hug") count++;
    }
    return count;
  }
  const lines = new Set();
  let priorHugs = 0, priorKiss = 0;
  for (const bond of [0, 6, 18, 36, 60]) {
    const state = save(bond, 0);
    const count = hugs(state);
    const chance = kissChance(state);
    assert.ok(count > priorHugs && count < hugs(state, { hugPace: "often" }));
    assert.ok(chance > priorKiss && chance <= .30);
    assert.ok(kissChance(state, { kissPace: "often" }) > chance);
    assert.equal(hugs(state, { hugPace: "off" }), 0);
    assert.equal(kissChance(state, { kissPace: "off" }), 0);
    assert.equal(hugs(state, { kissPace: "off" }), count);
    assert.equal(kissChance(state, { hugPace: "off" }), chance);
    const fixed = { bondCling: false };
    assert.equal(hugs(state, fixed), hugs(save(18, 0)));
    assert.equal(kissChance(state, fixed), kissChance(save(18)));
    assert.equal(delayMs(state, low, "often", fixed), delayMs(save(18), low, "often"));
    const hug = newWish(state, null, null, () => .5, fixed);
    assert.equal(hug.type, "hug");
    assert.equal(hug.pose, "askHug");
    assert.ok(actionById(hug.pose));
    assert.notEqual(newWish(state, hug, "hug", high).line, hug.line);
    lines.add(hug.line);
    priorHugs = count;
    priorKiss = chance;
  }
  assert.equal(lines.size, 5);
});

test("关闭联动重排待机邀请，固定档内升级不会反复推迟来访", () => {
  const f = fixture();
  f.v.arm(0);
  f.v.configure("come", 100, "normal", { bondCling: false });
  assert.equal(f.v.due, 65100);
  f.save = save(0);
  f.v.arm(4000);
  assert.equal(f.v.due, 65100);
  f.v.configure("come", 5000, "normal", { bondCling: true });
  assert.equal(f.v.due, 100000);
});

test("出发后关闭主动求抱时按最新偏好提示，正在求抱时收起并在空闲时折返", async () => {
  for (const beforeArrival of [true, false]) {
    const f = fixture(() => 85, () => .5);
    const { v } = f;
    await v.begin(null);
    const now = performance.now();
    const close = time => v.configure("come", time, "normal", { hugPace: "off" });
    if (beforeArrival) close(now);
    v.moved(v.route, { movedX: 85 }, now + 500);
    v.tick(now + 900, 30000);
    if (beforeArrival) {
      assert.equal(v.asking().type, "head");
      continue;
    }
    assert.equal(v.asking().type, "hug");
    close(now + 1000);
    assert.equal(f.hides, 1);
    assert.equal(v.asking(), null);
    f.busy = true;
    v.tick(now + 2000, 0);
    assert.equal(v.route, null);
    f.busy = false;
    v.tick(now + 3000, 0);
    assert.deepEqual(f.moves, [1, -1]);
    v.moved(v.route, { movedX: -85 }, now + 3500);
    assert.equal(v.current, null);
    assert.equal(v.due, now + 3500 + delayMs(f.save, () => .5));
  }
});

test("求抱被婉拒或超时后调整偏好不会立即追问，重新互动也要等够冷静期", async () => {
  for (const decline of [true, false]) {
    const { v } = fixture(() => 0, () => .5);
    await v.begin(null);
    v.tick(v.current.until, 30000);
    assert.equal(v.asking().type, "hug");
    const now = v.current.until - (decline ? 1000 : 0);
    if (decline) v.finish(now, false);
    else v.tick(now, 40000);
    v.tick(now + 800, 40000);
    v.configure("come", now + 900, "often", { bondCling: false });
    assert.equal(v.due, Infinity);
    v.arm(now + 1000);
    assert.equal(v.due, now + 90000);
  }
});

test("关闭主动求抱不影响手动试播，也不提前打断已经开始的回抱和飞吻", async () => {
  for (const requested of [null, "hug"]) {
    const f = fixture(() => 0, () => .5);
    const { v } = f;
    const disable = time => v.configure("stay", time, "normal", { hugPace: "off" });
    v.configure("stay", 0, "normal");
    if (requested) disable(1);
    await v.begin(requested);
    const now = v.current.until;
    v.tick(now, 30000);
    if (requested) disable(now + 100);
    assert.equal(v.asking().type, "hug");
    v.finish(now + 500, true);
    disable(now + 1000);
    assert.equal(f.hides, 1);
    assert.equal(v.current.phase, "rest");
    assert.equal(v.current.until, (now + 500) + 3300);
    f.busy = true;
    v.tick(now + 4000, 0);
    assert.equal(v.current.phase, "rest");
    f.busy = false;
    v.tick(now + 5500, 0);
    assert.equal(v.current, null);
    assert.ok(Number.isFinite(v.due));
  }
});

test("撒娇三档都随亲密度加快，偶尔模式仍在打盹前触发", () => {
  let prior = Infinity;
  for (const bond of [0, 6, 18, 36, 60]) {
    const state = save(bond);
    assert.ok(delayMs(state, high, "quiet") < 155000);
    for (const random of [low, high]) {
      assert.ok(delayMs(state, random, "often") < delayMs(state, random));
      assert.ok(delayMs(state, random) < delayMs(state, random, "quiet"));
    }
    assert.ok(delayMs(state, low, "often") < prior);
    prior = delayMs(state, low, "often");
  }
});

test("频率变更重排待机中的邀请，不打断已出发的互动，关闭后不再发起", async () => {
  const f = fixture();
  f.v.arm(0);
  f.v.configure("come", 100, "often");
  assert.equal(f.v.due, 100 + delayMs(f.save, low, "often"));
  await f.v.begin("head");
  const run = f.v.current;
  assert.ok(run);
  f.v.configure("come", 200, "quiet");
  assert.equal(f.v.current, run);
  f.v.configure("off", 300, "often");
  assert.equal(f.v.current, null);
  f.v.arm(400);
  assert.equal(f.v.due, Infinity);
  f.v.configure("stay", 500, "quiet");
  assert.equal(f.v.due, 500 + delayMs(f.save, low, "quiet"));
});

test("到点才自动来访，规划期间不重复派发，抵达时会重新核对库存", async () => {
  const f = fixture();
  const { v } = f;
  v.arm(0);
  v.tick(v.due - 1, 30000);
  f.busy = true;
  v.tick(v.due, 30000);
  assert.deepEqual(f.plans, []);
  f.busy = false;
  v.tick(v.due, 30000);
  v.tick(v.due, 30000);
  assert.deepEqual(f.plans, [[true, false]]);
  await Promise.resolve();
  f.save.snacks = 0;
  v.tick(v.current.until, 30000);
  assert.equal(v.asking().type, "head");
  assert.equal(f.prompts.length, 1);
});

test("左右小跑均按窗口实际位移折返，答应后先做完感谢动作，再回原点等下次来访", async () => {
  for (const x of [-1400, -220]) {
    const box = { ...bounds };
    const f = fixture(() => approachDistance(box, area, { x, y: 330 }));
    const { v } = f;
    await v.begin("feed");
    let now = performance.now();
    function walk() {
      let error = 0;
      for (let i = 0; v.route && i < 300; i++) {
        now += 50;
        const step = stride(50, box.height, 1, v.route.remaining, error);
        error = step.error;
        if (!step.step) continue;
        const result = advanceWithinWorkArea(box, area, f.moves.at(-1), step.step);
        box.x = result.x;
        v.moved(v.route, result, now);
      }
      assert.equal(v.route, null);
    }
    walk();
    assert.equal(box.x - bounds.x, v.current.offset);
    assert.equal(v.asking(), null);
    v.tick(v.current.until, 30000);
    assert.equal(v.asking().type, "feed");
    v.finish(now + 800, true);
    v.finish(now + 801, true);
    assert.equal(f.hides, 1);
    assert.equal(v.asking(), null);
    now = v.current.until;
    v.tick(now - 1, 0);
    assert.equal(v.route, null);
    f.busy = true;
    v.tick(now, 0);
    assert.equal(v.route, null);
    f.busy = false;
    v.tick(now, 0);
    assert.deepEqual(f.moves, x < -800 ? [-1, 1] : [1, -1]);
    walk();
    assert.equal(box.x, bounds.x);
    assert.equal(f.stops, 2);
    assert.equal(v.current, null);
    assert.equal(v.due, now + 42000);
  }
});

test("碰到边界只退回实际走过的距离，婉拒和超时后都不追问", async () => {
  for (const decline of [true, false]) {
    const f = fixture(() => 150);
    const { v } = f;
    await v.begin("head");
    v.moved(v.route, { movedX: 12, hitEdge: true }, 1000);
    v.tick(v.current.until, 40000);
    const end = decline ? 2000 : v.current.until;
    if (decline) v.finish(end, false);
    else v.tick(end, 60000);
    assert.equal(v.asking(), null);
    assert.equal(f.hides, 1);
    v.tick(end + 800, 60000);
    assert.equal(v.route.remaining, 12);
    v.moved(v.route, { movedX: -12 }, end + 1200);
    assert.equal(v.current, null);
    v.tick(end + 30000, 50000);
    assert.equal(f.plans.length, 1);
    assert.equal(v.due, Infinity);
    v.arm(end + 31000);
    assert.equal(v.due, end + 90000);
  }
});

test("模式切换取消尚未结束的规划，旧计划和旧移动回执不能影响新请求", async () => {
  let resolve;
  const pending = new Promise(r => { resolve = r; });
  const f = fixture(move => move ? pending : 0);
  const { v } = f;
  const first = v.begin("feed");
  v.configure("stay", 100);
  await v.begin("head");
  resolve(85);
  await first;
  v.tick(v.current.until, 0);
  assert.equal(v.asking().type, "head");
  assert.deepEqual(f.plans, [[true, true], [false, true]]);
  assert.deepEqual(f.moves, []);
  v.configure("off", 2000);
  await v.begin("head");
  v.arm(2001);
  assert.equal(v.enabled, false);
  assert.equal(v.due, Infinity);
  assert.equal(v.current, null);
  v.configure("come", 3000);
  await v.begin("feed");
  const oldRoute = v.route;
  v.cancel(3100);
  assert.equal(f.stops, 1);
  await v.begin("head");
  v.moved(oldRoute, { movedX: 10 }, 3200);
  assert.equal(v.route.remaining, 85);
  assert.equal(v.route.offset, 0);
  v.configure("off", 3300);
  assert.equal(f.stops, 2);
});

test("手动试播规划失败或规划途中变忙都不弹出心愿，也不会停掉之后的自动来访", async () => {
  for (const plan of [() => null, () => Promise.reject(Error("IPC")), () => 50]) {
    const f = fixture(plan);
    const { v } = f;
    const start = performance.now();
    const pending = v.begin("head");
    f.busy = true;
    await pending;
    assert.equal(v.current, null);
    assert.deepEqual(f.moves, []);
    assert.deepEqual(f.prompts, []);
    assert.ok(Number.isFinite(v.due) && v.due >= start + 42000);
  }
});

test("移动失败、异常回执和超时都能退出行走，不会卡住或显示心愿", async () => {
  for (const fault of [null, { movedX: NaN }, { movedX: 101 }, "timeout"]) {
    const f = fixture(() => 100);
    const { v } = f;
    await v.begin("head");
    if (fault === "timeout") v.tick(v.current.until, 30000);
    else v.moved(v.route, fault, performance.now());
    assert.equal(v.current, null);
    assert.equal(f.stops, 1);
    assert.equal(f.prompts.length, 0);
    assert.ok(Number.isFinite(v.due));
  }
});

test("主动请求奖励只给成功的摸头或投喂，失败和冷却期不扣鱼、不加分", () => {
  const requested = { requested: true };
  const initial = save(4);
  const pat = advance(initial, "head", requested, 3000);
  assert.equal(pat.bond, 2);
  assert.equal(pat.state.pats, 1);
  assert.equal(pat.unlock.at, 6);
  assert.equal(advance(pat.state, "feed", requested, 3100).state, pat.state);
  const feed = advance(pat.state, "feed", requested, 5000);
  assert.equal(feed.bond, 4);
  assert.equal(feed.snacks, -1);
  assert.equal(feed.state.feeds, 1);
  assert.equal(advance(initial, "body", requested, 3000).bond, 1);
  assert.equal(advance(initial, "head", { requested: false }, 3000).bond, 1);
  const empty = save(6, 0);
  assert.equal(advance(empty, "feed", requested, 3000).state, empty);
});
