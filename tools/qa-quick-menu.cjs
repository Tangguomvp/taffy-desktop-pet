// node tools/qa-quick-menu.cjs。可将 TAFFY_QA_ASAR 设为本地打包产物中的 app.asar。
// 真实桌宠、主进程和独立菜单在临时用户目录内运行，不注册托盘、全局热键或鼠标监听。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { once } = require("node:events");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const out = path.join(__dirname, "qa", process.env.TAFFY_QA_ASAR ? "quick-menu-asar" : "quick-menu");
const report = path.join(out, "verify.log");
const log = text => fs.appendFileSync(report, text + "\n");
fs.mkdirSync(out, { recursive:true });
const tempDir = path.resolve(require("node:os").tmpdir());
const profile = (process.versions.electron && process.env.QUICK_MENU_QA_PROFILE) ||
  fs.mkdtempSync(path.join(tempDir, "taffy-quick-menu-"));

if (!process.versions.electron) {
  fs.writeFileSync(report, "");
  const env = { ...process.env, TAFFY_UPDATE:"0", QUICK_MENU_QA_PROFILE:profile };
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
    if (path.dirname(profile) === tempDir && path.basename(profile).startsWith("taffy-quick-menu-")) {
      fs.rmSync(profile, { recursive:true, force:true, maxRetries:5 });
    }
  }
  if (run.error) log(run.error.stack);
  const text = fs.readFileSync(report, "utf8");
  process.stdout.write(text);
  process.exitCode = run.status === 0 && text.endsWith("PASS\n") ? 0 : 1;
} else {
  const { app, screen } = require("electron");
  for (const key of ["userData", "sessionData", "logs"]) app.setPath(key, profile);
  const base = path.resolve(process.env.TAFFY_QA_ASAR || path.join(__dirname, ".."));
  const windows = new Set();
  const shown = new Set();
  const fail = e => { log(e.stack || String(e)); app.exit(1); };
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
  app.on("browser-window-created", (_, w) => {
    windows.add(w);
    w.setSkipTaskbar(true);
    w.setSkipTaskbar = w.focus = w.webContents.focus = () => {};
    w.show = w.showInactive = () => shown.add(w);
    const hide = w.hide.bind(w);
    w.hide = () => { shown.delete(w); hide(); };
    w.once("closed", () => { windows.delete(w); shown.delete(w); });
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
    m.exports();
    const pet = [...windows][0];
    await once(pet.webContents, "did-finish-load");
    assert.equal(find("index"), pet);
    const js = code => pet.webContents.executeJavaScript(code);
    const settings = patch => js("window.pet.setSettings(" + JSON.stringify(patch) + ")");
    const expect = (code, timeout) => until(() => js(code), code, timeout);
    await expect("document.getElementById('loader').hidden && !!__petDebug().zones.body", 30000);
    await wait(250);
    let menu;
    const run = code => menu.webContents.executeJavaScript(code);
    const key = value => run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown'," +
      JSON.stringify({key:value, bubbles:true, cancelable:true}) + "))");
    const visible = id => run(`!!document.querySelector('[data-act="${id}"]')?.getClientRects().length`);
    const open = async () => {
      assert(!shown.has(menu));
      await js(`(() => {
        const {x,y} = __petDebug().zones.body;
        document.querySelector('#stage canvas').dispatchEvent(new MouseEvent('contextmenu',
          {button:2,bubbles:true,cancelable:true,clientX:x,clientY:y,screenX:window.screenX+x,screenY:window.screenY+y}));
      })()`);
      await until(() => {
        menu = find("quick-menu");
        return menu && shown.has(menu);
      }, "opening popup");
      await until(() => visible("feed"), "menu content");
      await wait(160);
      assert.equal([...windows].filter(w=>w.webContents.getURL().includes("/quick-menu.html")).length,1);
      assert.equal(menu.isVisible(), false);
    };
    const closed = () => until(() => !shown.has(menu), "closing popup");
    const click = async id => {
      const [x, y] = await run(`(() => {
        const button = document.querySelector('[data-act="${id}"]');
        const r = button.getBoundingClientRect(), x = Math.floor(r.x+r.width/2), y = Math.floor(r.y+r.height/2);
        if(button.disabled || !button.contains(document.elementFromPoint(x,y))) throw Error("Unreachable ${id}");
        return [x,y];
      })()`);
      for (const type of ["mouseMove", "mouseDown", "mouseUp"]) {
        menu.webContents.sendInputEvent({type, x, y, button:"left", clickCount:1});
      }
      if (!["bigger","smaller"].includes(id)) await closed();
    };
    const layout = async name => {
      const b = menu.getBounds();
      const p = pet.getBounds();
      assert(b.x >= area.x-1 && b.y >= area.y-1 &&
        b.x+b.width <= area.x+area.width+1 && b.y+b.height <= area.y+area.height+1);
      assert(b.x+b.width <= p.x+p.width/2 || b.x >= p.x+p.width/2, "menu covered center of pet");
      const clipped = await run(`[...document.querySelectorAll('button')].filter(b => {
        if (!b.getClientRects().length) return false;
        const r = b.getBoundingClientRect();
        return r.left < -1 || r.top < -1 || r.bottom > innerHeight+1 || r.right > innerWidth+1 ||
          b.scrollWidth > b.clientWidth+2 || b.scrollHeight > b.clientHeight+2;
      }).map(b=>b.dataset.act)`);
      assert.deepEqual(clipped, []);
      const image = await menu.webContents.capturePage();
      assert(!image.isEmpty());
      fs.writeFileSync(path.join(out, name+".png"), image.toPNG());
      log(name+" "+JSON.stringify({pet:p,popup:b}));
    };

    await open();
    assert.equal(pet.getBounds().width, 180);
    await layout("tiny-left");
    for (const id of ["settings","actions","outfits","day","play","chat","companion","quit"]) {
      assert(await visible(id), "missing "+id);
    }
    assert(await run("document.querySelector('#snacks').textContent.includes('3')"));
    assert(await run("document.querySelector('#scale').textContent.includes('50%')"));
    assert(await run("document.querySelector('[data-act=smaller]').disabled"));
    await key("ArrowDown");
    assert(await run("!!document.activeElement.dataset.act"));
    await key("Escape");
    await closed();
    await open();
    menu.emit("blur");
    await closed();
    assert.equal(await js("localStorage.getItem('taffy-play-v1')"), null);
    log("PASS Esc and blur without care effects");

    await open();
    await click("feed");
    await expect("JSON.parse(localStorage.getItem('taffy-play-v1'))?.snacks===2");
    await open();
    assert(await run("document.querySelector('#snacks').textContent.includes('2')"));
    await key("Home");
    assert(await run("document.activeElement.dataset.act==='feed'"));
    for (let i=0; i<15 && !await run("document.activeElement.dataset.act==='chat'"); i++) await key("Tab");
    assert(await run("document.activeElement.dataset.act==='chat'"));
    for (const type of ["keyDown","char","keyUp"]) {
      menu.webContents.sendInputEvent({type, keyCode:type==="char"?"\r":"Enter"});
    }
    await closed();
    await expect("!document.querySelector('#chatbar').hidden");
    await js("document.querySelector('#chatClose').click()");
    await expect("innerHeight===280");
    log("PASS feed, stock sync, keyboard chat");

    pet.setPosition(area.x+area.width-182, area.y+area.height-282);
    await wait(260);
    await open();
    await layout("tiny-right");
    await click("day-draw");
    await expect("__petDebug().day.drawing");
    await js("document.querySelector('.magic-close').click()");
    await expect("!__petDebug().day.drawing");
    await open();
    await click("day-focus");
    await expect("__petDebug().day.focus.active");
    await open();
    assert(await run("document.querySelector('[data-act=day-focus]').textContent.includes('暂停')"));
    await click("day-focus");
    await expect("__petDebug().day.focus.paused");
    await settings({magicDraw:false, petCamera:false, focusTimer:false});
    await open();
    for (const id of ["day-draw", "day-photo", "day-focus"]) assert(!(await visible(id)));
    await layout("shortcuts-off");
    await click("bigger");
    await expect("innerWidth>180");
    const scaleIs = pct => until(()=>run("document.querySelector('#scale').textContent==='"+pct+"%'"),"scale "+pct);
    await scaleIs(60);
    const origin = menu.getBounds();
    await click("bigger");
    await scaleIs(70);
    await click("smaller");
    await scaleIs(60);
    assert(shown.has(menu));
    assert.deepEqual(menu.getBounds(),origin);
    await click("close");
    assert.equal(await js("JSON.parse(localStorage.getItem('taffy-play-v1')).feeds"),1);
    log("PASS draw, focus, switches, resize and repeated open/close");

    await open();
    assert(await run("document.querySelector('#scale').textContent==='60%'"));
    await js(`(() => {
      const key = 'taffy-play-v1', oldValue = localStorage.getItem(key);
      const newValue = JSON.stringify({...JSON.parse(oldValue),snacks:0});
      localStorage.setItem(key,newValue);
      window.dispatchEvent(new StorageEvent('storage',{key,oldValue,newValue}));
    })()`);
    await until(() => run("document.querySelector('[data-act=feed]').disabled && document.querySelector('#snacks').textContent==='0'"),
      "empty snacks disabling feed");
    await key("Home");
    assert(await run("document.activeElement.dataset.act!=='feed'"));
    await click("close");
    assert([...windows].every(w => !w.isVisible()));
    log("PASS live stock change and disabled feed");
    await settings({sizeIndex:1});
    await expect("innerWidth===280");
    await settings({sizeIndex:2});
    await expect("innerWidth===360");
    log("PASS pet size presets");
    await open();
    await click("day");
    const isPage = page => until(async () => {
      const w = find("settings");
      return w && await w.webContents.executeJavaScript("document.querySelector('nav a[aria-current]')?.id==='"+page+"Jump'");
    }, "menu to " + page);
    await isPage("day");
    const settingsWindow = find("settings");
    await open();
    await click("companion");
    await isPage("companion");
    assert.equal(find("settings"),settingsWindow);
    assert.equal([...windows].filter(w => w.webContents.getURL().includes("/settings.html")).length,1);
    log("PASS one settings window and correct pages");
    log("PASS");
  }
  app.whenReady().then(verify).then(()=>app.exit(0),fail);
}
