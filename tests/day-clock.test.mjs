import test from "node:test";
import assert from "node:assert/strict";
import { createDayClock, readFocus, focusView } from "../renderer/day-clock.mjs";
import { DAY_DEFAULTS } from "../renderer/day-options.mjs";
import { playOptions, playPatch } from "../renderer/play-options.mjs";

function clockTest(prefs={}) {
  let time = new Date(2026, 2, 31, 9).getTime();
  const storage = new Map();
  const env = { now:()=>time, storage:{ getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v) } };
  const fresh = () => {
    const timer = createDayClock(env);
    timer.configure(playOptions(prefs));
    return timer;
  };
  return { fresh, timer:fresh(), advance:ms=>time+=ms, configure:obj=>Object.assign(prefs,obj) };
}

test("日常小屋设置独立保存，保留旧开关，提醒默认关闭",()=>{
  const saved = playOptions({memories:false, gamesEnabled:false, personality:"shy"});
  assert.equal(saved.breakReminder,false);
  assert.deepEqual(playPatch(DAY_DEFAULTS),DAY_DEFAULTS);
  assert.deepEqual(playPatch({waveHello:1,breakReminder:"true",focusLength:25,photoStyle:"__proto__",
    drawLevel:"invalid",waveSense:["eager"],photoPose:"walk",breakKind:null}),{});
  assert.deepEqual(playOptions({...saved,photoStyle:"night",focusLength:"45"}),
    {...saved,photoStyle:"night",focusLength:"45"});
});
test("暂停时冻结，重载延续同一轮，新时长只影响下一轮",()=>{
  const {timer,advance,configure,fresh}=clockTest({focusLength:"5"});
  timer.command("toggle");
  assert.equal(timer.view().label,"05:00");
  advance(70001);
  timer.command("toggle");
  assert.equal(timer.view().label,"03:50");
  advance(200000);
  assert.equal(timer.view().label,"03:50");
  const restored=fresh();
  assert(restored.view().paused);
  restored.configure(playOptions(configure({focusLength:"45"})));
  restored.command("toggle");
  assert(restored.quiet);
  advance(230000);
  assert.equal(restored.poll(false),null);
  assert.equal(restored.view().today,1);
  assert.equal(restored.poll(true).minutes,5);
  assert.equal(restored.poll(true),null);
  restored.command("toggle");
  assert.equal(restored.view().label,"45:00");
  assert.equal(fresh().view().today,1);
});
test("停止和关闭不会重复结算，跨日重置当天轮数",()=>{
  const {timer,advance,fresh}=clockTest({focusLength:"15"});
  timer.command("toggle");
  timer.command("stop");
  advance(920000);
  assert.equal(timer.poll(true),null);
  assert.equal(timer.view().today,0);
  timer.command("toggle");
  advance(900000);
  assert.equal(timer.poll(true).type,"focus");
  assert.equal(timer.view().today,1);
  advance(86400000);
  assert.equal(timer.view().today,0);
  timer.command("toggle");
  timer.configure(playOptions({focusTimer:false}));
  assert.equal(fresh().view().active,false);
  assert(!timer.command("toggle"));
});
test("定时提醒在专注中暂停，忙完后只提醒一次，按选择轮换",()=>{
  const {timer,advance}=clockTest({breakReminder:true,breakEvery:"20"});
  timer.command("toggle");
  advance(1200000);
  assert.equal(timer.poll(true),null);
  advance(300000);
  assert.equal(timer.poll(true).type,"focus");
  assert.equal(timer.poll(true),null);
  advance(7200000);
  assert.equal(timer.poll(false),null);
  assert.equal(timer.poll(true).action,"offer");
  assert.equal(timer.poll(true),null);
  advance(1200000);
  assert.equal(timer.poll(true).action,"lookAround");
  timer.configure(playOptions({breakReminder:false}));
  advance(86400000);
  assert.equal(timer.poll(true),null);
});
test("损坏的进度不生成提醒或负数倒计时",()=>{
  for(const raw of ["{","null",'{"minutes":999,"end":-1,"count":-8}']) {
    const v=focusView(readFocus({getItem:()=>raw}));
    assert.equal(v.active,false);
    assert.equal(v.today,0);
    assert.equal(v.label,"00:00");
  }
});
