// 真实主进程和模型，使用隔离存档。替换系统文件选择框，避免弹窗和写入用户的图片库。
const { app, screen } = require("electron");
const Module = require("node:module");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "taffy-day-"));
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
  w.webContents.on("console-message",e=>{if(e.level==="error")fail(new Error(e.message));});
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
  fs.writeFileSync(preferences, JSON.stringify({x,y,width:380,height:570,soundMuted:true,visitMode:"off",memories:false}));
  m.exports();
  const js = code=>win.webContents.executeJavaScript(code);
  await require("node:events").once(win.webContents,"did-finish-load");
  const stop = Date.now()+25000;
  while (!await js("document.getElementById('loader').hidden")) {
    assert(Date.now()<stop);
    await wait(80);
  }

  const out = path.join(__dirname, "qa",process.env.TAFFY_QA_ASAR?"day-packaged":"day");
  fs.mkdirSync(out,{recursive:true});
  const until = async (test, timeout=8500) => {
    const end = Date.now()+timeout;
    while (!await js(test)) {
      assert(Date.now()<end,"timeout "+test+" "+ JSON.stringify(await js("__petDebug().day")));
      await wait(55);
    }
  };
  const shot = async name=>fs.writeFileSync(path.join(out,name+".png"),(await win.webContents.capturePage()).toPNG());
  const command = cmd=>js("window.pet.petCommand('day-"+cmd+"')");
  const settings = data=>js("window.pet.setSettings("+JSON.stringify(data)+")");
  const stamp = ()=>js("JSON.parse(localStorage.getItem('taffy-daily-wishes-v1'))");
  let destination = "", calls=0;
  require("electron").dialog.showSaveDialog = async () => {
    calls++;
    return destination ? {canceled:false,filePath:destination} : {canceled:true};
  };
  await js(`
    window.draw = shape => {
      const pad=document.querySelector(".magic-pad");
      document.querySelector('[data-shape="'+shape+'"]').click();
      const path=pad.querySelector(".magic-guide path");
      for (let i=0;i<=100;i++) {
        const p=path.getPointAtLength(path.getTotalLength()*i/100).matrixTransform(path.getScreenCTM());
        const type=i===0?"pointerdown":i===100?"pointerup":"pointermove";
        pad.dispatchEvent(new PointerEvent(type,{bubbles:true,buttons:i===100?0:1,clientX:p.x,clientY:p.y,pointerId:1}));
      }
    };
    window.days = () => __petDebug().day;
    true;`);
  await until("document.querySelector('#bubble').hidden");
  for(const x of [60,310,65,305,67]) {
    await js("window.dispatchEvent(new PointerEvent('pointermove',{clientX:"+x+",clientY:84,buttons:0}))");
    await wait(85);
  }
  await until("__petDebug().gesture==='wave'");
  assert.equal((await stamp()).counts.wave,1);
  console.log("PASS real wave in blank area");
  await command("draw");
  await until("days().drawing");
  await wait(330);
  await shot("drawing");
  await js("draw('heart')");
  await until("!days().drawing && __petDebug().gesture==='doubleHeart'");
  await wait(1800);
  await shot("heart");
  assert.equal((await stamp()).counts.draw,1);
  await command("draw");
  await until("days().drawing");
  await js("draw('circle')");
  await until("!days().drawing && document.getElementById('bubble').textContent.includes('圈')");
  assert.equal((await stamp()).total,1);
  await command("draw");
  await until("days().drawing");
  await js("draw('star')");
  await until("!days().drawing && __petDebug().gesture==='twinkle'");
  assert.equal((await stamp()).total,1);
  await command("draw");
  await until("days().drawing");
  await settings({magicDraw:false});
  await until("!days().drawing && document.querySelector('[data-act=day-draw]').hidden");
  await command("draw");
  await wait(240);
  assert(!await js("days().drawing"));
  console.log("PASS all three drawn reactions, stamp once, disable during drawing");
  await settings({focusLength:"5",breakReminder:true,breakKind:"look"});
  await command("focus");
  await until("days().focus.active && !days().focus.paused");
  await command("focus");
  await until("days().focus.paused");
  await settings({focusLength:"45"});
  await command("focus");
  await until("!days().focus.paused && days().focus.label.startsWith('04:')");
  await command("stop");
  await until("!days().focus.active");
  await command("break");
  await until("__petDebug().action==='lookAround'");
  console.log("PASS focus start/pause/resume/stop, stretch break");
  await settings({photoPose:"current"});
  await command("photo");
  await until("days().photo");
  await until("!days().photo");
  assert.equal(calls,1);
  for (const [style,pose] of [["sakura","doubleHeart"],["night","kittenPaws"],["clear","peace"]]) {
    destination = path.join(profile,style+".png");
    const old=calls;
    await settings({photoStyle:style,photoPose:pose});
    await command("photo");
    await until("days().photo");
    await until("!days().photo",15000);
    assert.equal(calls,old+1);
    const photo=fs.readFileSync(destination);
    assert.equal(photo.readUInt32BE(16),1080);
    assert.equal(photo.readUInt32BE(20),1350);
    const bubble = await js("document.querySelector('#bubble').textContent");
    assert(bubble.includes("收好"), "Unexpected photo result: " + bubble);
    fs.copyFileSync(destination,path.join(out,style+".png"));
    console.log("PASS",style,pose,photo.length);
  }
  await command("photo");
  await until("days().photo");
  await settings({petCamera:false});
  await until("!days().photo");
  await wait(1550);
  assert.equal(calls,4);
  assert.equal(await js("localStorage.getItem('taffy-play-v1')"),null);
  assert.equal(win.isVisible(),false);
  console.log("PASS no progress mutation, cancel photo, disable in flight");
}
app.whenReady().then(qa).then(()=>app.exit(0),fail);
