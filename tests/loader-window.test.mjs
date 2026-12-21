import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { attachLoader, loadingRegion } from "../renderer/loader-window.cjs";

function fixture(native = true) {
  const hooks = new Map(), hints = [], shapes = [], mouse = [];
  const win = Object.assign(new EventEmitter(),{
    webContents: Object.assign(new EventEmitter(), {
      isDestroyed: () => !!win.closed,
      send: (channel,value) => hints.push([channel,value]),
    }),
    isDestroyed: () => !!win.closed,
    hookWindowMessage: (id,f) => hooks.set(id,f),
    setIgnoreMouseEvents: enabled => mouse.push(enabled),
    setShape: mask => shapes.push(mask),
    getContentSize: () => win.size,
    size: [180,280],
  });
  const loader = attachLoader(win,native);
  const start = () => win.webContents.emit("did-start-loading");
  start();
  return {win,loader,hints,shapes,mouse,start,hooks,
    enter:()=>hooks.get(0x231)(), leave:()=>hooks.get(0x232)()};
}

test("最小、奇数和最大窗口的卡片完整且上下留出穿透区域", () => {
  for (const [w,h] of [[180,280],[201,311],[269,408],[360,560],[612,952]]) {
    const {x,y,width,height}=loadingRegion(w,h);
    const margin=(w-Math.min(252,w-20))/2;
    assert(x>0 && x<=margin && x+width>=w-margin && x+width<w);
    assert(y>0 && y<=h*.46-88 && y+height>=h*.46+88 && y+height<h);
  }
});

test("无拖动时加载完成立即还原整窗，之后的窗口移动不再显示拖动状态", () => {
  const {win,loader,hints,shapes,mouse,enter,leave} = fixture();
  win.size=[460,720];
  win.emit("resize");
  assert.deepEqual(shapes.at(-1),[loadingRegion(460,720)]);
  assert.deepEqual(mouse,[false]);
  assert.equal(loader.ready(),undefined);
  assert.equal(loader.loading,false);
  assert.deepEqual(shapes.at(-1),[]);
  enter(); leave(); win.emit("resize");
  assert.deepEqual(hints,[]);
  assert.equal(shapes.length,3);
});

test("拖动期间完成加载时保留卡片，直到用户松手", async () => {
  const {loader,enter,leave,hints,shapes} = fixture();
  enter(); enter();
  const ready=loader.ready();
  assert.equal(ready,loader.ready());
  assert(ready instanceof Promise);
  assert(loader.loading && loader.moving);
  assert.equal(shapes.length,1);
  leave(); leave();
  await ready;
  assert.deepEqual(hints,[["loader-moving",true],["loader-moving",false]]);
  assert.deepEqual(shapes.at(-1),[]);
  assert(!loader.loading && !loader.moving);
});

test("松手早于加载完成时可以再次拖动，切换窗口或隐藏也能结束", async () => {
  for (const event of ["blur","hide"]) {
    const {loader,win,enter,leave,shapes} = fixture();
    enter(); leave();
    assert(loader.loading && !loader.moving);
    enter();
    const ready=loader.ready();
    win.emit(event);
    await ready;
    assert(!loader.loading);
    assert.deepEqual(shapes.at(-1),[]);
  }
});

test("重新加载清除上一轮抓取且不会解除新卡片区域，关闭不再访问窗口", async () => {
  const {loader,start,enter,win,shapes,mouse} = fixture();
  enter();
  const old = loader.ready();
  start();
  await old;
  assert(loader.loading && !loader.moving);
  assert.deepEqual(mouse,[false,false]);
  assert.deepEqual(shapes.at(-1),[loadingRegion(180,280)]);
  enter();
  const pending=loader.ready();
  win.closed=true;
  win.emit("closed");
  await pending;
  assert(!loader.loading && !loader.moving);
  assert.equal(shapes.length,2);
});

test("非 Windows 环境不依赖 Win32 消息与窗口裁剪", () => {
  const {loader,hooks,shapes}=fixture(false);
  loader.ready();
  assert(!loader.loading);
  assert.equal(shapes.length + hooks.size,0);
});
