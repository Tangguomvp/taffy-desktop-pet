const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const out = path.join(__dirname, "qa", process.env.TAFFY_QA_ASAR ? "affection-packaged" : "affection");
fs.mkdirSync(out,{recursive:true});
const log = line=>fs.appendFileSync(path.join(out,"test.log"),line+"\n");
const wait = ms=>new Promise(r=>setTimeout(r,ms));
const base = process.env.TAFFY_QA_ASAR || path.join(__dirname,"..");
async function qa() {
  fs.writeFileSync(path.join(out,"test.log"),"");
  const win = new BrowserWindow({show:false, frame:false, transparent:true, width:360,height:560,
    webPreferences:{preload:path.join(__dirname,"qa-preload.js"),offscreen:true,partition:"visits-test",
      webSecurity:false,backgroundThrottling:false,contextIsolation:true}});
  const wc = win.webContents;
  const errors = [];
  wc.on("console-message",e=>{ if(e.level==="error"){log(e.message);errors.push(e.message);} });
  const js = code=>wc.executeJavaScript(code);
  const until = async (condition,timeout=9200)=>{
    for (let at=Date.now();Date.now()-at<timeout;) {
      if(errors.length) throw Error(errors.join("\n"));
      if(await js(condition)) return;
      await wait(55);
    }
    throw Error("timeout "+condition+" "+JSON.stringify(await js("__petDebug().visit")));
  };
  const phase = p=>until("__petDebug().visit.phase==="+JSON.stringify(p));
  const emit = cmd=>js("__qaEmitTray("+JSON.stringify(cmd)+")");
  const click = id=>js("document.getElementById("+JSON.stringify(id)+").click()");
  const shot = async name=>{
    const im = await wc.capturePage();
    fs.writeFileSync(path.join(out,name+".png"),im.toPNG());log(name);
  };
  const save = ()=>js("JSON.parse(localStorage.getItem('taffy-play-v1'))");
  const dist = ()=> js("__qaVisits.x()");
  await win.loadFile(path.join(base,"renderer","index.html"));
  await until("document.getElementById('loader').hidden",24000);
  await wait(400);
  await js("__qaVisits.route(216)");
  await emit("ask-pat");
  await phase("going");
  await wait(850);
  await shot("run");
  await phase("asking");
  assert.equal(await dist(),216);
  assert.equal(await js("__petDebug().gesture"),"askPat");
  await wait(1680);
  await shot("askPat");
  await js(`for(const type of ["pointerdown","pointerup"])document.querySelector("#stage canvas").dispatchEvent(
    new PointerEvent(type,{clientX:180,clientY:220,button:0,bubbles:true}))`);
  assert.equal((await save()).bond,2);
  await wait(1100);
  await shot("careJoy");
  await phase(null);
  assert.equal(await dist(),0);
  await js("__qaVisits.route(-120)");
  await emit("ask-fish");
  await phase("asking");
  await wait(1560);
  await shot("askFish");
  await click("fulfill");
  await click("fulfill");
  assert.equal((await save()).snacks,2);
  assert.equal((await save()).bond,6);
  await phase(null);
  assert.equal(await dist(),0);
  log("pat, feed, once-only and return passed");
  await wait(900);
  // 只在当前隔离测试窗口快进，正常时钟继续推进，走自动调度路径。
  await js(`window.qaTime=performance.now.bind(performance); window.advance=ms=>{
      const offset=performance.now()-qaTime()+ms;
      performance.now=()=>qaTime()+offset;
    }; advance(__petDebug().visit.due-performance.now()+20)`);
  await phase("going");
  await phase("asking");
  await js("advance(26000)");
  await phase(null);
  assert.equal((await save()).bond,6);
  assert.equal(await dist(),0);
  assert.equal(await js("Number.isFinite(__petDebug().visit.due)"),false);
  log("auto and timeout passed");
  await js("__qaVisits.mode('stay')");
  win.setContentSize(200,310);
  await emit("ask-pat");
  await phase("asking");
  await wait(1040); await shot("tiny");
  assert.equal(await dist(),0);
  await click("later");
  await phase(null);
  await js("__qaVisits.mode('off')");
  await emit("ask-fish");
  await wait(400);
  assert.equal(await js("__petDebug().visit.phase"),null);
  await js("__qaVisits.mode('come');__qaVisits.route(470)");
  await emit("ask-fish");
  await phase("going");
  await wait(620);
  await emit({ cmd:"play-action",motion:"doubleHeart" });
  await phase(null);
  const stop=await dist();
  await wait(650);
  assert.equal(await dist(),stop);
  assert.equal(await js("__petDebug().gesture"),"doubleHeart");
  assert.deepEqual(errors,[]);
  await win.loadURL("about:blank");
  await wait(200);
  win.destroy();log("PASS");
}
app.whenReady().then(qa).then(()=>app.exit(0)).catch(e=>{log(String(e.stack)); console.error(e);app.exit(1);});
