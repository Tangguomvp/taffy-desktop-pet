import test from "node:test";
import assert from "node:assert/strict";
import { createSeat, createHold, followTarget } from "../renderer/companion-behavior.mjs";
import { playOptions, playPatch } from "../renderer/play-options.mjs";
import { seatY } from "../window-motion.cjs";

test("陪伴开关互不重置，旧版保留游戏、来访偏好，非法输入不入库", () => {
  const prefs = playOptions({ visitPace:"quiet", hiddenGames:["stars"] });
  assert(prefs.autoSeat && prefs.handHold && prefs.touchZones && prefs.memories);
  assert.equal(prefs.personality,"gentle");
  const off = { autoSeat:false, handHold:false, memories:false, touchZones:false, personality:"off" };
  const extra = { seatSwing:"lively", handDelay:"long", seatDelay:"late", touchScale:"wide",
    emotionStrength:"soft", memoryMode:"milestones" };
  assert.deepEqual(playOptions({ ...prefs, ...off, ...extra }), { ...prefs, ...off, ...extra });
  assert.deepEqual(playPatch({ handHold:1, touchZones:null, autoSeat:"false", personality:"constructor",
    seatSwing:"__proto__", touchScale:[], handDelay:["long"], memoryMode:"all" }), {});
});

test("停靠采用当前屏工作区，负坐标和超高窗口也能坐下", () => {
  const area = { y:-1000, height:932 };
  assert.equal(seatY({height:560},area), -628);
  assert.equal(seatY({height:1100},area), -1000);
});

test("自动坐下等待安静时机，每轮空闲只坐一次，困意优先", () => {
  const seat = createSeat();
  const options = playOptions();
  assert(!seat.tick(59000, .1, options, 59000, false));
  assert(!seat.tick(61000, .1, options, 61000, true));
  assert(seat.tick(62000, .1, options, 62000, false));
  assert(seat.active && seat.weight > 0 && seat.weight < 1);
  seat.tick(63000, 1, options, 63000, false);
  assert.equal(seat.weight,1);
  assert(seat.tick(85000,.1,options,85000,false));
  assert(!seat.active && seat.weight>0 && seat.weight<1);
  assert(!seat.tick(95000,1,options,95000,false));
  assert.equal(seat.weight,0);
  seat.stop(true);
  assert(!seat.tick(300000,.1,options,180000,false));
  assert(seat.tick(400000,.1,options,61000,false));
});

test("手动试坐可中断，换开关后立即恢复", () => {
  const seat = createSeat();
  seat.start(1000,true);
  seat.tick(3000,1,playOptions(),0,true);
  assert(seat.active);
  assert(seat.tick(4000,.12,playOptions({autoSeat:false}),0,false));
  assert(!seat.active);
  seat.tick(5000,1,playOptions({autoSeat:false}),130000,false);
  assert.equal(seat.weight,0);
});

test("先伸手再合拢，长距离牵引有上限，松开时平滑还原", () => {
  const hand = createHold();
  hand.offer("L",100,{x:5,y:6,r:4});
  hand.tick(.15,null,560);
  assert(hand.weight>0 && hand.weight<1 && !hand.grip);
  hand.press("L",350,{clientX:999,clientY:-999,pointerId:6});
  assert(hand.held && !hand.offered);
  for(let i=0;i<18;i++) hand.tick(.05,{x:154,y:231},560);
  assert.equal(hand.grip,1);
  assert.equal(hand.weight,1);
  assert(hand.dx>0 && hand.dx<=.14 && hand.dy<0 && hand.dy>=-.14);
  hand.release();
  hand.tick(.1,null,560);
  assert(!hand.active && hand.grip<hand.weight && hand.grip>0);
  hand.tick(.4,null,560);
  assert.equal(hand.weight,0);
  assert.equal(hand.grip,0);
});

test("掌心附近不原地踏步，触边即停，反向可直接走", () => {
  assert.equal(followTarget(14,560),null);
  assert.equal(followTarget(-131,560,-1),null);
  assert.equal(followTarget(131,560,-1).direction,1);
  assert.equal(followTarget(-91,560).direction,-1);
});
