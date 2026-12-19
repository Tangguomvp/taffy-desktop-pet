import test from "node:test";
import assert from "node:assert/strict";

import { DOUBLE_TAP_MS, POKE_WINDOW_MS, planTap } from "../renderer/tap-plan.mjs";

const run = (times, start = 1000) => {
  let state = { lastTap: 0, pokeStreak: 0, lastPokeAt: 0 };
  const plans = [];
  let t = start;
  for (const gap of times) {
    t += gap;
    const plan = planTap({ now: t, ...state });
    state = plan.next;
    plans.push(plan);
  }
  return plans;
};

test("a single tap speaks and plays the tap cue", () => {
  const [plan] = run([0]);
  assert.equal(plan.kind, "speak");
  assert.equal(plan.cue, "tap");
});

test("a double tap becomes a spin and plays NO voice cue", () => {
  const plans = run([0, 120]);
  assert.equal(plans[1].kind, "spin");
  assert.equal(plans[1].cue, null, "转圈有自己的 swoosh，不该再播台词");
});

test("the third tap after a double tap starts a fresh single tap", () => {
  const plans = run([0, 120, 200]);
  assert.equal(plans[1].kind, "spin");
  assert.equal(plans[2].kind, "speak", "双击已经把 lastTap 清零了");
});

// 这条是这个 bug 的核心：升级成跺脚的那一次点击，只能播 stomp，
// 不能再同时播 tap（原来就是先播 tap 再升级，两句叠在一起）
test("the escalating tap plays the stomp cue, and only that", () => {
  const plans = run([0, 500, 500, 500, 500]);
  assert.deepEqual(
    plans.map((p) => p.kind),
    ["speak", "speak", "warn", "warn", "stomp"],
    "3 次开始收费警告，5 次开始跺脚"
  );
  // 跺脚的台词由 startStomp 自己播（走路撞墙也用同一段代码），
  // 所以这里必须是 null —— 否则一次点击会播两遍
  assert.equal(plans[4].cue, null, "跺脚那一次不能由 onTap 再播一次");
  assert.equal(plans[2].cue, "tap", "收费警告仍然是 tap 台词");
});

test("每一次点击最多对应一个 cue", () => {
  const plans = run([0, 400, 400, 400, 400, 400, 400]);
  for (const plan of plans) {
    assert.ok(plan.cue === null || typeof plan.cue === "string", "cue 只能是一个名字或 null");
  }
  // 越过阈值之后每次继续点都会再跺一次（和原来的行为一致）
  assert.equal(plans.filter((p) => p.kind === "stomp").length, 3);
});

test("the poke streak expires after the window", () => {
  const plans = run([0, 400, POKE_WINDOW_MS + 1000]);
  assert.equal(plans[2].kind, "speak", "隔了 7 秒以上要重新计数，不能直接跳到 warn");
  assert.equal(plans[2].next.pokeStreak, 1);
});

test("double tap is only recognised inside the window", () => {
  const plans = run([0, DOUBLE_TAP_MS + 50]);
  assert.equal(plans[1].kind, "speak");
});

test("state carries forward so the caller can just copy it back", () => {
  const plan = planTap({ now: 5000, lastTap: 4000, pokeStreak: 2, lastPokeAt: 4000 });
  assert.equal(plan.kind, "warn");
  assert.equal(plan.next.pokeStreak, 3);
  assert.equal(plan.next.lastTap, 5000);
  assert.equal(plan.next.lastPokeAt, 5000);
});
