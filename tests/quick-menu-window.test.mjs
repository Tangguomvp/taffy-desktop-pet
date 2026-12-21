import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { menuBounds, setupQuickMenu } from "../renderer/quick-menu-main.cjs";

const desktop = { x:0, y:0, width:1366, height:728 };
const pet = { x:485, y:140, width:360, height:560 };

test("点击左半身向左打开，右半身向右打开，紧贴人物边缘", () => {
  const left = menuBounds(pet,{x:630,y:380},desktop,390);
  const right = menuBounds(pet,{x:690,y:380},desktop,390);
  assert.equal(left.x + left.width, pet.x + .2 * pet.width);
  assert.equal(right.x, pet.x + .8 * pet.width);
  assert.equal(right.y + right.height,desktop.height);
  assert.equal(right.width,286);
});

test("右下角自动翻到左侧，左上角向右展开，负原点副屏也不跨屏", () => {
  const area = { x:-1440, y:-110, width:1440, height:860 };
  const br = menuBounds({...pet,x:-360,y:190},{x:-120,y:710},area,403);
  assert(br.x + br.width <= -288);
  assert.equal(br.y + br.height,750);
  const tl = menuBounds({...pet,x:-1440,y:-110},{x:-1300,y:-97},area,364);
  assert.equal(tl.y,area.y);
  assert(tl.x >= -1152);
});

test("竖屏两侧都放不下时使用头顶空间，小于菜单的工作区整窗限宽限高", () => {
  const narrow = { x:0, y:0, width:460, height:1080 };
  const above = menuBounds({...pet,x:50,y:520},{x:230,y:745},narrow,402);
  assert(above.y + above.height <= 520 + 560 * .28 + 1);
  const tiny = { x:22,y:-37,width:234,height:218 };
  assert.deepEqual(menuBounds(pet,{x:90,y:100},tiny,520),tiny);
});

test("不同缩放、屏幕边界和负坐标都保留在显示器工作区内", () => {
  for (const [width,height] of [[180,280],[360,560],[612,952]]) {
    for (const area of [desktop,{x:-1360,y:-1080,width:1360,height:1040},{x:90,y:141,width:324,height:334}]) {
      for (const dx of [0,.2,.5,.8,1]) for (const dy of [0,.2,.5,.8,1]) {
        const x = area.x + area.width * dx, y = area.y + area.height * dy;
        const b = menuBounds({x:x-width/2,y:y-height/2,width,height},{x,y},area,426);
        assert(Object.values(b).every(Number.isInteger));
        assert(b.x>=area.x && b.x+b.width<=area.x+area.width);
        assert(b.y>=area.y && b.y+b.height<=area.y+area.height);
      }
    }
  }
});

// 用假窗口检验异步加载、抢焦点和生命周期，无需打开 Electron 窗口。
function fixture(onScale) {
  const ipcMain = new EventEmitter();
  const actions = [], windows = [];
  class Window extends EventEmitter {
    constructor(options) {
      super();
      this.options=options;
      this.webContents = Object.assign(new EventEmitter(),{
        isDestroyed:()=>this.dead, setWindowOpenHandler() {},
        send:(_,ticket,state)=>{ this.ticket=ticket; this.state=state; },
      });
      if (options) windows.push(this);
    }
    getContentBounds() { return pet; }
    isDestroyed() { return this.dead; }
    isAlwaysOnTop() { return false; }
    destroy() { this.dead=true; this.emit("closed"); }
    setBounds(bounds) { this.bounds=bounds; }
    setMenu() {}
    setAlwaysOnTop() {}
    loadFile() { return Promise.resolve(); }
    show() { this.visible=true; }
    focus() {}
    hide() { this.visible=false; this.emit("blur"); }
  }
  const owner = new Window();
  const screen = {getDisplayNearestPoint: () => ({workArea:desktop})};
  const api = setupQuickMenu({getPetWindow:()=>owner,onScale,onSelect:id=>actions.push(id)},
    {ipcMain,screen,BrowserWindow:Window});
  const emit = (w,name,...args) => ipcMain.emit("quick-menu-"+name,{sender:w.webContents},...args);
  const open = () => {
    emit(owner,"open",{x:187,y:401,state:{snacks:3}});
    const w=windows.at(-1);
    w.webContents.emit("did-finish-load");
    emit(w,"ready",w.ticket,389);
    return w;
  };
  return { owner,actions,windows,emit,open,api };
}

test("只接受桌宠发起和菜单本身选择，打开前更新合并，关闭时连点只派发一次", () => {
  const {owner,windows,actions,emit,api} = fixture();
  emit({webContents:{}},"open",{x:9,y:9});
  assert.equal(windows.length,0);
  emit(owner,"open",{x:124,y:305});
  const [popup] = windows;
  assert(popup.options.skipTaskbar && popup.options.webPreferences.sandbox);
  assert(!popup.visible);
  api.update({snacks:12,focus:"running",secret:"hidden"});
  popup.webContents.emit("did-finish-load");
  assert.equal(popup.state.snacks,12);
  assert(!("secret" in popup.state));
  emit(owner,"ready",popup.ticket,380);
  assert(!popup.visible);
  emit(popup,"ready",popup.ticket,380);
  assert(popup.visible);
  emit(popup,"select",popup.ticket,"unknown");
  emit(owner,"select",popup.ticket,"quit");
  assert.deepEqual(actions,[]);
  emit(popup,"select",popup.ticket,"chat");
  emit(popup,"select",popup.ticket,"quit");
  assert.deepEqual(actions,["chat"]);
  assert(!popup.visible);
  owner.emit("closed");
  assert(popup.isDestroyed());
});

test("菜单调节大小时按钮可以连点，越界点击被忽略，写入失败可安全收起", () => {
  const steps = [];
  const {owner,actions,open,emit,api} = fixture(delta => {
    owner.emit("resize");
    owner.emit("move");
    steps.push(delta);
    if (steps.length===3) throw Error("write failed");
    return { scale:1+steps.length*.1, canGrow:true, canShrink:true };
  });
  const popup=open();
  api.update({scale:.5,canShrink:false,canGrow:true});
  const select = id => emit(popup,"select",popup.ticket,id);
  select("smaller");
  select("bigger");
  select("bigger");
  assert.deepEqual(steps,[.1,.1]);
  assert.equal(popup.state.scale,1.2);
  assert(popup.visible);
  select("smaller");
  assert.deepEqual(actions,["scale-error"]);
  assert(!popup.visible);
});

test("重开时丢弃上一轮点击，失焦、移动、隐藏、重载及退出均能收起", () => {
  const {owner,windows,actions,emit,open} = fixture();
  const popup=open();
  const old=popup.ticket;
  popup.emit("blur");
  emit(owner,"update",{snacks:88});
  assert(!popup.visible);
  open();
  emit(popup,"select",old,"feed");
  assert(popup.visible);
  for(const event of ["move","resize","hide","minimize"]) {
    owner.emit(event);
    assert(!popup.visible);
    open();
  }
  owner.webContents.emit("did-start-loading");
  assert(!popup.visible);
  open();
  owner.destroy();
  assert.equal(windows.length,1);
  assert(popup.isDestroyed());
  assert.deepEqual(actions,Array(7).fill("close"));
  assert.equal(owner.listenerCount("move"),0);
});
