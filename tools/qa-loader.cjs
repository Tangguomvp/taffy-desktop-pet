// node tools/qa-loader.cjs。可将 TAFFY_QA_ASAR 设为本地打包产物中的 app.asar。
// 在隔离的隐藏窗口里延后 PMX 请求，验证卡片、Win32 命中、拖动跨越加载完成和位置保存。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { once } = require("node:events");
const { probe } = require("./qa-loader-hit.cjs");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const dpi = process.env.TAFFY_QA_DPI;
if (dpi && !["1","1.25","1.5","2"].includes(dpi)) throw Error("Expected TAFFY_QA_DPI = 1, 1.25, 1.5 or 2");
const out = path.join(__dirname, "qa", (process.env.TAFFY_QA_ASAR ? "loader-asar" : "loader") + (dpi ? "-"+dpi : ""));
const report = path.join(out, "verify.log");
const log = text => fs.appendFileSync(report, text + "\n");
fs.mkdirSync(out, { recursive:true });
const tempDir = path.resolve(require("node:os").tmpdir());
const profile = (process.versions.electron && process.env.LOADER_QA_PROFILE) ||
  fs.mkdtempSync(path.join(tempDir, "taffy-loader-"));

if (!process.versions.electron) {
  fs.writeFileSync(report, "");
  const env = { ...process.env, TAFFY_UPDATE:"0", LOADER_QA_PROFILE:profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.DEEPSEEK_API_KEY;
  const fd = fs.openSync(path.join(out, "electron.log"), "w");
  let run;
  try {
    run = require("node:child_process").spawnSync(require("electron"),
      ["--user-data-dir=" + profile, __filename], {
        env, windowsHide:true, stdio:["ignore", fd, fd], timeout:90000,
      });
  } finally {
    fs.closeSync(fd);
    if (path.dirname(profile) === tempDir && path.basename(profile).startsWith("taffy-loader-")) {
      fs.rmSync(profile, { recursive:true, force:true, maxRetries:5 });
    }
  }
  if (run.error) log(run.error.stack);
  const text = fs.readFileSync(report, "utf8");
  process.stdout.write(text);
  process.exitCode = run.status === 0 && text.endsWith("PASS\n") ? 0 : 1;
} else {
  const { app, screen } = require("electron");
  if (dpi) app.commandLine.appendSwitch("force-device-scale-factor",dpi);
  for (const key of ["userData", "sessionData", "logs"]) app.setPath(key, profile);
  const base = path.resolve(process.env.TAFFY_QA_ASAR || path.join(__dirname, ".."));
  const hooks = new Map(), ignores = [];
  const windows = new Set();
  const fail = e => { log(e.stack || String(e)); app.exit(1); };
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
  app.on("browser-window-created", (_, w) => {
    windows.add(w);
    const hook = w.hookWindowMessage.bind(w);
    w.hookWindowMessage = (message,callback) => {
      hooks.set(message,callback);
      hook(message,callback);
    };
    const ignore = w.setIgnoreMouseEvents.bind(w);
    w.setIgnoreMouseEvents = (value,...args) => { ignores.push(value); ignore(value,...args); };
    w.setSkipTaskbar(true);
    w.setSkipTaskbar = w.focus = w.webContents.focus = () => {};
    w.show = w.showInactive = () => {};
    w.once("closed", () => windows.delete(w));
    w.on("show", () => fail(Error("Unexpected visible window")));
    w.webContents.setBackgroundThrottling(false);
    w.webContents.on("preload-error", (_, file, error) => fail(Error(file + " " + error)));
    w.webContents.on("did-fail-load", (_, code, error, url) => fail(Error([code,error,url].join(" "))));
    w.webContents.on("console-message", e => { if (e.level === "error") fail(Error(e.message)); });
  });
  async function until(test, description, timeout = 6500) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await test()) return;
      await wait(50);
    }
    throw Error("Timed out " + description);
  }
  const find = name => [...windows].find(w => w.webContents.getURL().includes("/renderer/" + name + ".html"));
  async function verify() {
    assert.equal(app.isPackaged, false);
    assert.equal(app.getPath("userData"), profile);
    const file = path.join(base, "main.js");
    const m = new Module(file, module);
    m.filename = file;
    m.paths = Module._nodeModulePaths(base);
    const ready = app.whenReady;
    app.whenReady = () => new Promise(() => {});
    try {
      m._compile(fs.readFileSync(file, "utf8") +
        "\napplyToolWindow=()=>{}; module.exports=createWindow;", file);
    } finally { app.whenReady = ready; }
    const area = screen.getPrimaryDisplay().workArea;
    fs.writeFileSync(path.join(profile, "pet-settings.json"), JSON.stringify({
      x:area.x + 3, y:area.y + 3, width:180, height:280, scale:.5,
      soundMuted:true, visitMode:"off", memories:false, dailyWishes:false, autoSeat:false,
    }));
    let resume;
    const { session } = require("electron");
    session.defaultSession.webRequest.onBeforeRequest((request,callback) => {
      if (!resume && /\.pmx$/i.test(request.url)) resume = () => callback({});
      else callback({});
    });
    m.exports();
    const pet = [...windows][0];
    await once(pet.webContents, "did-finish-load");
    assert.equal(find("index"), pet);
    const js = code => pet.webContents.executeJavaScript(code);
    const expect = (code, timeout) => until(() => js(code), code, timeout);
    await until(() => !!resume, "PMX fetch", 18000);
    const size = async (width,height) => {
      pet.setResizable(true);
      pet.setSize(width,height);
      pet.setResizable(false);
      const [w,h]=pet.getContentSize();
      log("Requested "+width+"x"+height+", client "+w+"x"+h);
      assert(Math.abs(w-width)<=4 && Math.abs(h-height)<=4);
      await expect("Math.abs(innerWidth-"+w+")<=2 && Math.abs(innerHeight-"+h+")<=2");
      await wait(220);
    };
    const capture = async name => {
      await js("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
      await wait(160);
      const card = await js(`(() => {
        const el=document.querySelector(".loader-card"), r=el.getBoundingClientRect();
        const clip = [el,...el.querySelectorAll("p,.loader-grip")].filter(e=>e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1).map(e=>e.className);
        return {x:r.x, y:r.y, width:r.width, height:r.height, drag:getComputedStyle(el).webkitAppRegion,
          inner:[innerWidth,innerHeight], clip, dpr:devicePixelRatio};
      })()`);
      log(name+" "+JSON.stringify(card));
      assert.equal(card.drag,"drag");
      assert(card.x>=8 && card.y>0 && card.x+card.width<=card.inner[0]-8 && card.y+card.height<card.inner[1]);
      assert.deepEqual(card.clip,[]);
      const image = await pet.webContents.capturePage();
      assert(!image.isEmpty());
      fs.writeFileSync(path.join(out,name+".png"),image.toPNG());
      const points = [[.15,.12],[.50,.43],[.67,.55],[.55,.71],[.83,.9]].map(([fx,fy])=>({x:card.x+fx*card.width,y:card.y+fy*card.height}));
      points.push({x:4,y:6},{x:card.inner[0]-6,y:card.inner[1]-6});
      if (card.x>30) points.push({x:8,y:card.y+70});
      return points;
    };
    const native = async pts => {
      const rows = await probe(pet,pts);
      if (!rows) return;
      log(JSON.stringify(rows));
      for (const row of rows.slice(0,5)) {
        assert.equal(row.hit,2,"expected HTCAPTION on the loader");
        assert.equal(row.inRegion,true,"expected visible drag area");
      }
      for (const row of rows.slice(5)) {
        assert.notEqual(row.hit,2);
        assert.equal(row.inRegion,false,"transparent desktop area");
      }
    };
    const title = await js("document.querySelector('.loader-text').innerHTML");
    await js("document.querySelector('.loader-status').textContent='正在加载  2 / 9';document.querySelector('.loader-progress').classList.remove('indeterminate');document.querySelector('.loader-progress-fill').style.width='22%'");
    await wait(380);
    const tiny = await capture("tiny");
    await native(tiny);
    await js("document.querySelector('#loader').classList.add('error');document.querySelector('.loader-text').textContent='模型没钻出来喵，看看 借物.txt 和 models 文件夹。'");
    await wait(180);
    await capture("error");
    await js("document.querySelector('#loader').classList.remove('error');document.querySelector('.loader-text').innerHTML="+JSON.stringify(title));
    await size(612,Math.min(952,area.height-8));
    await capture("large");
    await size(360,560);
    const points=await capture("normal");
    await native(points);
    if (process.platform === "win32") {
      hooks.get(0x231)();
      await expect("document.querySelector('.loader-card.dragging')!==null");
      await wait(180);
      await capture("moving");
      pet.setPosition(area.x+120, area.y+38);
    }
    resume();
    if (process.platform === "win32") {
      await expect("document.querySelector('.loader-status').textContent==='准备好啦！'",30000);
      await wait(700);
      assert(await js("!document.getElementById('loader').hidden && !document.querySelector('.fade-out')"));
      assert(!ignores.includes(true));
      hooks.get(0x232)();
    }
    await expect("document.getElementById('loader').hidden && !!__petDebug().zones.body",30000);
    await until(()=>ignores.length>=2,"re-evaluating mouse passthrough");
    const after=await probe(pet,points);
    log("after "+JSON.stringify(after));
    if (after) assert(after.every(r=>r.hit!==2 && r.inRegion!==false));
    assert(await js("!document.querySelector('.loader-card.dragging')"));
    assert.equal(pet.isVisible(),false);
    log("Card releases cleanly after drag, without a residual drag area");
    if (process.platform === "win32") {
      const prefs = JSON.parse(fs.readFileSync(path.join(profile, "pet-settings.json"),"utf8"));
      assert.deepEqual([prefs.x,prefs.y],pet.getPosition());
      const [x0,y0] = pet.getPosition();
      await js(`(() => {
        const {x,y} = __petDebug().zones.body;
        const ox=window.screenX+x, oy=window.screenY+y;
        const fire=(type,dx,dy,buttons)=>document.querySelector('#stage canvas').dispatchEvent(
          new PointerEvent(type,{pointerId:1,pointerType:"mouse",button:0,buttons,bubbles:true,
            cancelable:true,clientX:x,clientY:y,screenX:ox+dx,screenY:oy+dy}));
        fire("pointerdown",0,0,1);
        fire("pointermove",24,16,1);
        fire("pointerup",24,16,0);
        fire("pointermove",54,44,0);
      })()`);
      await wait(550);
      const [x1,y1] = pet.getPosition();
      assert(Math.abs(x1-x0-24)<=2 && Math.abs(y1-y0-16)<=2, "incorrect body drag after release");
      log("PASS regular pointer drag after loading, release prevents extra movement");
    }

    log("PASS");
  }
  app.whenReady().then(verify).then(()=>app.exit(0),fail);
}
