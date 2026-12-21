// 隐藏窗口内使用真正的主进程、preload 和显示器工作区，单独测试停靠、拖动接管与位置存盘。
const { app, screen } = require("electron");
const Module = require("node:module");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "taffy-window-"));
for (const key of ["userData","sessionData","logs"]) app.setPath(key,profile);
const base = process.env.TAFFY_QA_ASAR || path.resolve(__dirname, "..");
const preferences = path.join(profile,"pet-settings.json");
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const fail = err => { console.error(err); app.exit(1); };
process.on("uncaughtException",fail);
process.on("unhandledRejection",fail);
let win;
app.on("browser-window-created",(_,w) => {
  win = w;
  w.show = w.showInactive = w.focus = w.setSkipTaskbar = () => {};
  w.webContents.setBackgroundThrottling(false);
  w.on("show",()=>fail(Error("unexpected show")));
});
async function qa() {
  const file = path.join(base,"main.js");
  const m = new Module(file,module);
  m.filename = file;
  m.paths = Module._nodeModulePaths(base);
  const ready = app.whenReady;
  app.whenReady = () => new Promise(()=>{});
  try {
    m._compile(fs.readFileSync(file,"utf8") +
      "\napplyToolWindow=()=>{}; module.exports=createWindow;",file);
  } finally { app.whenReady = ready; }
  const area = screen.getPrimaryDisplay().workArea;
  const y = area.y + 12;
  const x = area.x + 44;
  const saved = () => JSON.parse(fs.readFileSync(preferences,"utf8"));
  fs.writeFileSync(preferences, JSON.stringify({x,y,width:300,height:430,soundMuted:true,visitMode:"off",memories:false}));
  m.exports();
  const js = code=>win.webContents.executeJavaScript(code);
  const bounds = () => win.getBounds();
  await require("node:events").once(win.webContents,"did-finish-load");
  const stop = Date.now()+25000;
  while (!await js("document.getElementById('loader').hidden")) {
    assert(Date.now()<stop);
    await wait(80);
  }
  await js("window.pet.petCommand('seat-toggle')");
  await wait(1450);
  assert(await js("__petDebug().companion.seat"));
  assert.equal(bounds().x,x);
  assert(Math.abs(bounds().y + bounds().height - area.height - area.y)<=1);
  assert.equal(saved().y,y);
  await js("window.pet.petCommand('seat-toggle')");
  await wait(1360);
  assert(Math.abs(bounds().y-y)<=1);
  console.log("PASS real dock & original location", bounds());
  await js("window.pet.petCommand('seat-toggle')");
  await wait(180);
  await js("window.pet.setSettings({autoSeat:false})");
  await wait(1120);
  assert(!await js("__petDebug().companion.seat"));
  assert(Math.abs(bounds().y-y)<=1);
  await js("window.pet.setSettings({autoSeat:true})");
  await js("window.pet.petCommand('seat-toggle')");
  await wait(1070);
  await js("window.pet.seatDock(false);window.pet.moveBy(16,-24)");
  await wait(80);
  const dragTo = bounds();
  await wait(1130);
  assert.deepEqual(bounds(), dragTo);
  assert(Math.abs(dragTo.x - x - 16)<=1);
  assert(Math.abs(saved().y - dragTo.y)<=1, "Saved y " + saved().y + " expected " + dragTo.y);
  assert.equal(win.isVisible(),false);
  assert.equal(await js("localStorage.getItem('taffy-companion-memory-v1')"), null);
  console.log("PASS live disable, drag interrupts restore and persists",dragTo);
}
app.whenReady().then(qa).then(()=>app.exit(0),fail);
