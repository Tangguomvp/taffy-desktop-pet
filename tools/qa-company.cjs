// 独立的无声桌宠窗口，只在测试窗口内推进时钟、控制抽签和模拟移动回执。
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const base = process.env.TAFFY_QA_ASAR || path.join(__dirname, "..");
const out = path.join(__dirname, "qa", process.env.TAFFY_QA_ASAR ? "company-packaged" : "company");
fs.mkdirSync(out, {recursive:true});
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = s => fs.appendFileSync(path.join(out, "test.log"), s + "\n");

async function qa() {
  fs.writeFileSync(path.join(out, "test.log"), "");
  const win = new BrowserWindow({ show:false, frame:false, transparent:true, width:360, height:560,
    webPreferences:{ preload:path.join(__dirname,"qa-preload.js"), partition:"company-test", offscreen:true,
      webSecurity:false, backgroundThrottling:false, contextIsolation:true } });
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const errors = [];
  wc.on("console-message", e => { if (e.level === "error") errors.push(e.message); });
  const until = async (condition,timeout=10500) => {
    for (let at=Date.now(); Date.now()-at<timeout;) {
      assert.deepEqual(errors, []);
      if (await js(condition)) return;
      await wait(45);
    }
    throw Error("timeout " + condition + " " + JSON.stringify(await js("__petDebug()")));
  };
  const emit = cmd => js("__qaEmitTray(" + JSON.stringify(cmd) + ")");
  const shot = async name => fs.writeFileSync(path.join(out,name+".png"),(await wc.capturePage()).toPNG());
  await win.loadFile(path.join(base, "renderer", "index.html"));
  await until("document.getElementById('loader').hidden", 24000);
  await wait(450);
  await js(`
    __qaVisits.settings({visitMode:'off',handDelay:'short',seatDelay:'soon',personality:'shy'});
    __qaVisits.route(0);
    window.state = () => __petDebug().companion;
    window.point = key => __petDebug().zones[key];
    window.send = (type,p,buttons=0) => document.querySelector('#stage canvas').dispatchEvent(
      new PointerEvent('pointer'+type,{pointerId:1,clientX:p.x,clientY:p.y,screenX:p.x,screenY:p.y,buttons,button:0,bubbles:true}));
    window.touch = key => { const p=point(key); send("down",p,1);send("up",p); };
    window.album = () => JSON.parse(localStorage.getItem('taffy-companion-memory-v1'));
    true;
  `);
  await emit("seat-toggle");
  await until("state().seatWeight===1 && __qaVisits.seated()");
  await wait(250);
  await shot("seat");
  await js("__qaVisits.settings({autoSeat:false})");
  await until("state().seatWeight===0 && !__qaVisits.seated()");
  await emit("seat-toggle");
  assert.equal(await js("state().seat"),false);
  await js("__qaVisits.settings({autoSeat:true});__petDebug.setIdleMs(25100)");
  await until("state().seat && __qaVisits.seated()");
  await js("__petDebug.setIdleMs(null)");
  await emit("seat-toggle");
  await until("!state().seat && state().seatWeight===0");
  log("PASS manual and auto seat, disable and return");
  await js("send('move',point('handR'))");
  await until("state().offered && state().handWeight===1");
  await shot("offer");
  await js("send('down',point('handR'),1);send('move',{x:292,y:222},1)");
  await until("state().hand && state().grip===1 && __qaVisits.x()>20");
  await shot("hold");
  const x = await js("__qaVisits.x()");
  await js("send('move',{x:-60,y:288},1)");
  await until("__qaVisits.x() < " + (x - 18));
  await js("send('up',{x:-60,y:288})");
  await until("!state().hand && state().handWeight===0");
  assert.equal(await js("album().counts.hold"),1);
  assert(await js("state().mood.intensity>0"));
  await emit("hand-invite");
  await until("state().offered && state().handWeight===1");
  await js("send('down',point('handR'),1)");
  await until("state().hand");
  await js("__qaVisits.settings({handHold:false})");
  await until("!state().hand && state().handWeight===0");
  assert.equal(await js("album().counts.hold"),1);
  log("PASS hover, hold, walk both ways, release, disable during hold, one memory");
  await js("__qaVisits.settings({handHold:true})");
  await wait(500);
  await js("touch('handL')");
  await until("__petDebug().gesture==='highFive'");
  await wait(1000);
  await shot("high-five");
  await js("touch(point('handR').y < point('handL').y ? 'handR' : 'handL')");
  await until("state().lastTouch==='highFive' && album().counts.highFive===1");
  for (const [zone,type] of [['cheekL','cheek'],['nose','nose'],['hair','hair'],['head','head']]) {
    await wait(650);
    await js("touch('"+zone+"')");
    await until("state().lastTouch==='"+type+"'");
    if(type==='cheek') { await wait(800); await shot("cheek"); }
  }
  log("PASS high five and four distinct touch zones");
  const old = await js("JSON.stringify([album(),localStorage.getItem('taffy-play-v1')])");
  await emit("memory-play:hold");
  await until("state().replaying && __petDebug().gesture==='pinkyPromise'");
  assert.equal(await js("JSON.stringify([album(),localStorage.getItem('taffy-play-v1')])"),old);
  await js("__qaVisits.settings({memories:false,personality:'off',touchZones:false});touch('cheekR')");
  assert.equal(await js("state().mood"),null);
  assert.equal(await js("state().lastTouch"),"head");
  assert.equal(await js("JSON.stringify([album(),localStorage.getItem('taffy-play-v1')])"),old);
  log("PASS replay without progress, disable memory, personality and zones separately");
  assert.deepEqual(errors,[]);
  win.destroy();
  log("PASS");
}
app.whenReady().then(qa).then(()=>app.exit(0)).catch(e=>{log(String(e.stack));console.error(e);app.exit(1);});
