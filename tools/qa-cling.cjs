// 独立的无声桌宠窗口，只在测试窗口内推进时钟、控制抽签和模拟移动回执。
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const base = process.env.TAFFY_QA_ASAR || path.join(__dirname, "..");
const out = path.join(__dirname, "qa", process.env.TAFFY_QA_ASAR ? "cling-packaged" : "cling");
fs.mkdirSync(out, {recursive:true});
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = s => fs.appendFileSync(path.join(out, "test.log"), s + "\n");

async function qa() {
  fs.writeFileSync(path.join(out, "test.log"), "");
  const win = new BrowserWindow({ show:false, frame:false, transparent:true, width:360, height:560,
    webPreferences:{ preload:path.join(__dirname,"qa-preload.js"), partition:"cling-test", offscreen:true,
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
  const phase = p => until("__petDebug().visit.phase===" + JSON.stringify(p));
  const emit = cmd => js("__qaEmitTray(" + JSON.stringify(cmd) + ")");
  const click = id => js("document.getElementById('" + id + "').click()");
  const save = () => js("JSON.parse(localStorage.getItem('taffy-play-v1'))");
  const shot = async name => fs.writeFileSync(path.join(out,name+".png"),(await wc.capturePage()).toPNG());
  await win.loadFile(path.join(base, "renderer", "index.html"));
  await until("document.getElementById('loader').hidden", 24000);
  await wait(450);
  await js(`const time = performance.now.bind(performance);
    window.skip = ms => { const dt=performance.now()-time()+ms; performance.now=()=>time()+dt; };
    __qaVisits.route(170);
    Math.random=()=>.5;
    skip(__petDebug().visit.due - performance.now() + 20)`);
  await phase("going");
  assert.equal(await js("__petDebug().emotion"),"smile");
  await phase("asking");
  assert.equal(await js("__petDebug().visit.requested"),"hug");
  assert.equal(await js("__qaVisits.x()"),170);
  assert.equal(await js("document.querySelector('#fulfill span').textContent"),"抱抱");
  assert.equal(await js("document.querySelector('#fulfill img').offsetWidth"),0);
  // 超过原先 4.6 秒的手势长度之后，仍能直接点到小菲。
  await js("skip(8350)");
  await wait(260);
  assert.equal(await js("__petDebug().gesture"),"askHug");
  await shot("invite");
  await js(`Math.random=()=>.05;
    for(const type of ["pointerdown","pointerup"])document.querySelector("#stage canvas").dispatchEvent(
      new PointerEvent(type,{clientX:180,clientY:220,button:0,bubbles:true}))`);
  assert.equal(await js("__petDebug().hugging"),true);
  await phase("rest");
  await js("__petDebug.tap(); document.querySelector('#fulfill').click()");
  assert.equal((await save()).bond,1);
  assert.equal((await save()).snacks,3);
  await wait(910); await shot("hug");
  await until("__petDebug().gesture==='blowKiss'");
  await until("__petDebug().pout>.55");
  assert.equal(await js("__qaVisits.x()"),170);
  await until("__petDebug().wink>.65"); await shot("kiss");
  await phase(null);
  assert.equal(await js("__qaVisits.x()"),0);
  assert.equal((await save()).bond,1);
  log("PASS automatic run, late tap, one reward, full hug, kiss, return");

  await js("__qaVisits.settings({visitMode:'stay',hugPace:'off',kissPace:'off'})");
  await emit("ask-hug");
  await phase("asking");
  assert.equal(await js("__qaVisits.x()"),0);
  await click("fulfill");
  assert.equal(await js("__petDebug().hugging"),true);
  assert.equal((await save()).bond,2);
  await phase(null);
  assert.equal(await js("__petDebug().gesture"),null);
  await js("__qaVisits.settings({kissPace:'often'})");
  await emit("ask-hug");
  await phase("asking"); await click("later"); await phase(null);
  assert.equal((await save()).bond,2);
  assert.equal(await js("Number.isFinite(__petDebug().visit.due)"),false);
  log("PASS in place, manual trial, button, no kiss, decline and cooldown");

  await js("__qaVisits.settings({visitMode:'off',eyeRub:false})");
  await emit({cmd:"play-action",motion:"askHug"});
  await js("__petDebug.tap()");
  assert.equal(await js("__petDebug().hugging"),true);
  await emit({cmd:"play-action",motion:"doubleHeart"});
  await js("skip(4600)");
  await wait(360);
  assert.equal(await js("__petDebug().hugging"),false);
  assert.notEqual(await js("__petDebug().gesture"),"blowKiss");
  log("PASS switched action cancels pending response");
  await until("!__petDebug().gesture && document.querySelector('#bubble').hidden");
  await js("__petDebug.setIdleMs(181000)");
  await until("__petDebug().sleep.stage==='drowsy'");
  await wait(360);
  assert.equal(await js("__petDebug().gesture"),null);
  await js("__qaVisits.settings({eyeRub:true})");
  await until("__petDebug().gesture==='rubEyes'");
  await until("__petDebug().sleep.blink>.85");
  await shot("rub");
  await until("!__petDebug().gesture && __petDebug().sleep.stage==='drowsy'");
  await js("skip(5000); __qaVisits.settings({eyeRub:false}); __qaVisits.settings({eyeRub:true})");
  await wait(320);
  assert.equal(await js("__petDebug().gesture"),null);
  await js("__petDebug.setIdleMs(360000)");
  await until("__petDebug().sleep.stage==='asleep'");
  await js("__petDebug.setIdleMs(0)");
  await until("__petDebug().sleep.stage==='awake'");
  await js("__petDebug.setIdleMs(180000)");
  await until("__petDebug().gesture==='rubEyes'");
  log("PASS rub switch, once per nap, sleep and next wake cycle");
  assert.deepEqual(errors,[]);
  win.destroy();
  log("PASS");
}
app.whenReady().then(qa).then(()=>app.exit(0)).catch(e=>{log(String(e.stack));console.error(e);app.exit(1);});
