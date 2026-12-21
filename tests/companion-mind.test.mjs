import test from "node:test";
import assert from "node:assert/strict";
import { actionById, IDLE_MOTION_IDS } from "../renderer/actions.mjs";
import { EMOTIONS } from "../renderer/expressions.mjs";
import { COMPANION_CHOICES } from "../renderer/play-options.mjs";
import { createMind } from "../renderer/companion-mind.mjs";

const personalities = Object.keys(COMPANION_CHOICES.personality).filter(p => p !== "off");
const events = ["head", "body", "hug", "hold", "feed", "cheek", "nose", "hair", "hand", "highFive", "kiss", "game", "seat", "outfit"];

test("五种性格各有摸头反馈和待机偏好，反应动作、神态都可播放", () => {
  const voices = new Set(), idles = new Set();
  for (const personality of personalities) {
    const mind = createMind({ random: () => 0, now: () => 0 });
    const options = { personality };
    const a = mind.idle(options), b = mind.idle(options);
    assert.ok(IDLE_MOTION_IDS.includes(a) && IDLE_MOTION_IDS.includes(b));
    assert.notEqual(a, b);
    idles.add([a,b].join("/"));
    for (const type of events) {
      const first = mind.react(type, options);
      const next = mind.react(type, options, { won: true, requested: true });
      if (type === "head") voices.add(first.line);
      assert.notEqual(first.line, next.line);
      for (const reply of [first, next]) {
        assert.ok(actionById(reply.action), reply.action);
        assert.ok(EMOTIONS[reply.emotion]);
        assert.ok(reply.intensity > 0 && reply.intensity <= 1);
      }
      assert.ok(["smile", "blush", "omega"].includes(mind.mood(options).emotion));
    }
  }
  assert.equal(voices.size, 5);
  assert.equal(idles.size, 5);
});

test("互动影响心情，反复摸头有上限，强度由浓渐淡并回归原待机", () => {
  let clock = 0;
  const mind = createMind({ now: () => clock, random: () => .6 });
  const opts = { personality: "gentle", emotionStrength: "normal" };
  assert.equal(mind.idle(opts), null);
  assert.equal(mind.mood(opts), null);
  mind.react("feed", opts);
  assert.equal(mind.mood(opts).name, "满足");
  assert.ok(mind.idle(opts));
  for (let n = 0; n < 30; n++) mind.react("hug", opts, { requested: true });
  const initial = mind.mood(opts);
  assert.equal(initial.name, "心里暖暖");
  assert.ok(initial.intensity <= 1);
  clock = 16500;
  assert.equal(mind.mood(opts).intensity, initial.intensity / 2);
  clock = 33000;
  assert.equal(mind.mood(opts), null);
  assert.equal(mind.idle(opts), null);
});

test("情绪表现调整强度与持续时间，切换性格或关闭后残留心情清空", () => {
  let clock = 0;
  const mind = createMind({ now: () => clock, random: () => .2 });
  const gentle = { personality: "gentle" };
  const responses = ["soft", "normal", "rich"].map(emotionStrength => {
    mind.reset();
    clock = 0;
    const opts = { ...gentle, emotionStrength };
    const first = mind.react("head", opts);
    clock = 24000;
    return [first.intensity, mind.mood(opts)?.intensity ?? 0];
  });
  for (const i of [0,1]) assert.ok(responses[0][i] < responses[1][i] && responses[1][i] < responses[2][i]);
  assert.equal(mind.mood({ personality: "shy" }), null);
  mind.react("head", gentle);
  assert.equal(mind.react("head", { personality: "off" }), null);
  assert.equal(mind.mood(gentle), null);
});

test("关闭或未知性格不影响原流程和随机序列", () => {
  const mind = createMind({ random: () => assert.fail("不应抽选新动作") });
  for (const personality of ["off", "__proto__", "unknown", undefined]) {
    assert.equal(mind.react("hug", { personality }), null);
    assert.equal(mind.idle({ personality }), null);
    assert.equal(mind.mood({ personality }), null);
  }
});
