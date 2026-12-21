import test from "node:test";
import assert from "node:assert/strict";
import { createMagicTrail, recognizeTrail } from "../renderer/magic-trail.mjs";

function sample(count, point) {
  return Array.from({length:count+1}, (_,i)=>point(i*Math.PI*2/count, i));
}
const circle = sample(60, t=>({x:100*Math.cos(t), y:85*Math.sin(t)}));
const heart = [[88,200],[15,110],[0,77],[5,41],[29,23],[65,30],[90,51],[110,25],[153,22],
  [172,55],[171,94],[150,130],[89,198]].map(([x,y])=>({x,y}));
const pentagram = sample(5,t=>({ x:90*Math.cos(t*2), y:90*Math.sin(t*2) }));
const outline = sample(10,(t,i)=>({ x:(i%2?40:95)*Math.cos(t), y:(i%2?40:95)*Math.sin(t) }));

test("一笔画允许起点、方向、大小和倾斜变化，五角星既能交叉画也能描轮廓", () => {
  for (const [shape,expected] of [[heart,"heart"],[circle,"circle"],[pentagram,"star"],[outline,"star"]]) {
    for (const level of ["soft","normal","strict"]) assert.equal(recognizeTrail(shape,level),expected);
    const shifted = shape.slice(3,-1).concat(shape.slice(0,4)).reverse();
    const rotated = shifted.map(({x,y})=>({x:152+.61*x-.08*y,y:160+.08*x+.61*y}));
    assert.equal(recognizeTrail(rotated),expected);
  }
});

test("绘制快慢和起止点的小抖动不影响结果，精准档对缺口要求更高", () => {
  const jitter = circle.flatMap((p,i) => i%3 ? [p] : [p,p,{x:p.x+.8, y:p.y+.4}]);
  assert.equal(recognizeTrail(jitter),"circle");
  const gap = circle.slice(0,-6);
  assert.equal(recognizeTrail(gap,"normal"),"circle");
  assert.equal(recognizeTrail(gap,"strict"),null);
  const wide = circle.slice(0,-8);
  assert.equal(recognizeTrail(wide,"soft"),"circle");
  assert.equal(recognizeTrail(wide,"normal"),null);
});

test("小圈、点按、直线、方框、未收笔的弧线和来回乱划不触发动作", () => {
  const small = circle.map(({x,y})=>({x:x/10,y:y/10}));
  const line = circle.map(({x})=>({x,y:x*.36}));
  const box = [[0,0],[50,0],[100,0],[100,50],[100,100],[0,100],[0,0]].map(([x,y])=>({x,y}));
  for (const data of [null, [], [{}], small, line, box, circle.slice(0,32), circle.concat(circle),
    circle.concat({x:Infinity, y:42}), circle.concat({x:24,y:NaN})]) {
    assert.equal(recognizeTrail(data),null);
  }
});

function sweep(trail, xs, {start=0, step=100, level="normal"}={}) {
  return xs.map((x,i)=>trail.wave(x,260+i*1.4,start+step*i,360,560,level)).filter(Boolean).length;
}

test("挥手识别两次换向，同一连续动作和重置跟踪不会绕过冷却", () => {
  const trail=createMagicTrail();
  const moves=[90,212,95,214,106,230,90];
  assert.equal(sweep(trail,moves),1);
  trail.resetWave();
  assert.equal(sweep(trail,moves,{start:3300}),0);
  assert.equal(sweep(trail,moves,{start:9100}),1);
});

test("挥手灵敏度可调，普通掠过、抖动、慢移、斜划、离开窗口和拖动打断不触发", () => {
  assert.equal(sweep(createMagicTrail(),[0,15,50,100,165,260,340]),0);
  assert.equal(sweep(createMagicTrail(),[20,30,12,45,30,50]),0);
  assert.equal(sweep(createMagicTrail(),[90,180,90,180],{step:700}),0);
  assert.equal(sweep(createMagicTrail(),[90,180,90,180],{level:"soft"}),0);
  assert.equal(sweep(createMagicTrail(),[90,180,90,180]),1);
  assert.equal(sweep(createMagicTrail(),[90,150,90,150]),0);
  assert.equal(sweep(createMagicTrail(),[90,150,90,150],{level:"eager"}),1);
  const trail=createMagicTrail();
  for(let i=0; i<6; i++) assert.equal(trail.wave(i%2?120:30,90*i,50*i,360,560),false);
  assert.equal(sweep(trail,[20,190,30,-1,210],{start:1000}),0);
  assert.equal(sweep(trail,[70,225,96],{start:3000}),0);
  trail.resetWave();
  assert.equal(sweep(trail,[222],{start:3300}),0);
});
