// 在隐藏的 Electron 窗口内验证设置页。设置 TAFFY_QA_ASAR 可检查构建后的 app.asar。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { once } = require("node:events");
module.exports = function settingsQa({file, section, controls = "main"}, test) {
  const name = path.parse(file).name.replace(/^qa-/, "");
  const out = path.join(__dirname, "qa", name + (process.env.TAFFY_QA_ASAR ? "-asar" : ""));
  const report = path.join(out, "verify.log");
  const log = line => fs.appendFileSync(report, line + "\n");
  if (!process.versions.electron) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(report, "");
    const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "taffy-" + name + "-"));
    const env = { ...process.env, TAFFY_UPDATE: "0", SETTINGS_QA_PROFILE: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.DEEPSEEK_API_KEY;
    const fd = fs.openSync(path.join(out, "electron.log"), "w");
    let result;
    try {
      result = require("node:child_process").spawnSync(require("electron"),
        ["--user-data-dir=" + profile, file], {
          env, windowsHide: true, stdio: ["ignore", fd, fd], timeout: 50000,
        });
    } finally { fs.closeSync(fd); }
    if (result.error) log(result.error.stack);
    const text = fs.readFileSync(report, "utf8");
    process.stdout.write(text);
    process.exitCode = result.status === 0 && text.endsWith("PASS\n") ? 0 : 1;
  } else {
    const { app, BrowserWindow, ipcMain } = require("electron");
    const profile = process.env.SETTINGS_QA_PROFILE;
    assert.ok(profile && path.isAbsolute(profile));
    for (const key of ["userData", "sessionData", "logs"]) app.setPath(key, profile);
    const root = path.resolve(process.env.TAFFY_QA_ASAR || path.join(__dirname, ".."));
    const settingsPath = path.join(profile, "pet-settings.json");
    const settings = () => JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    const errors = [], commands = [];
    const fail = error => {
      log(error.stack || String(error));
      log(errors.join("\n"));
      app.exit(1);
    };
    process.on("uncaughtException", fail);
    process.on("unhandledRejection", fail);
    let win;
    app.on("browser-window-created", (_, w) => {
      win ??= w;
      w.show = w.showInactive = w.focus = () => {};
      w.setSkipTaskbar(true);
      w.webContents.setBackgroundThrottling(false);
      w.on("show", () => errors.push("Unexpected visible window"));
      w.webContents.on("console-message", e => { if (e.level === "error") errors.push(e.message); });
      w.webContents.on("preload-error", (_, file, e) => errors.push(file + " " + e));
      w.webContents.on("did-fail-load", (_, code, message) => errors.push(code + " " + message));
    });
    const run = code => win.webContents.executeJavaScript(code);
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    async function until(condition, title) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        assert.deepEqual(errors, []);
        if (await condition()) return;
        await delay(40);
      }
      throw Error("Timed out " + title);
    }
    const ready = () => until(() => run("document.querySelector('#sizes').childElementCount === 4 && document.getElementById('version').textContent.startsWith('v')"), "loading");
    const state = () => run("Object.fromEntries([...document.querySelectorAll('" + controls + " :is(select,input)')].map(el=>[el.id, el.type==='checkbox' ? el.checked : el.value]))");
    async function reload() {
      const loaded = once(win.webContents, "did-finish-load");
      win.reload();
      await loaded;
      await ready();
    }
    async function change(id, value) {
      await run("(()=>{ const el=document.getElementById('" + id + "'); if(el.disabled) throw Error(el.id+' disabled'); if(el.type==='checkbox') el.click(); else { el.value=" + JSON.stringify(value) + "; el.dispatchEvent(new Event('change')); } })()");
      await until(() => settings()[id] === value, "save " + id);
      await until(async () => (await state())[id] === value, "paint " + id);
    }
    async function click(selector) {
      await run("(()=>{const el=document.querySelector(" + JSON.stringify(selector) + "); el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect(); if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) || el.disabled)throw Error('Cannot reach '+el.id);el.click()})()");
    }
    async function checkLayout() {
      assert(await run("document.documentElement.scrollWidth<=innerWidth && document.body.scrollWidth<=innerWidth"));
      assert.deepEqual(await run("Array.from(document.querySelectorAll('header,nav,nav a,main,section,.card,.row,.dayBlock,.companionPrefs,button,select,li,summary,dialog')).filter(el=>el.getClientRects().length&&el.scrollWidth>el.clientWidth+2).map(el=>[el.id||el.tagName,el.scrollWidth,el.clientWidth])"), []);
    }
    async function screenshot(name) {
      await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
      await delay(230);
      await checkLayout();
      assert.equal(win.isVisible(), false);
      const capture = await win.webContents.capturePage();
      assert(!capture.isEmpty());
      fs.writeFileSync(path.join(out, name + ".png"), capture.toPNG());
      log(name + " " + JSON.stringify(await run("[innerWidth,innerHeight]")));
    }
    async function check() {
      assert.equal(app.isPackaged, false);
      assert.equal(app.getPath("userData"), profile);
      fs.writeFileSync(settingsPath, JSON.stringify({ hiddenGames:["rps"], soundMuted:true, visitPace:"quiet" }));
      // 使用真实的设置 IPC，不创建托盘、桌宠、热键和更新服务。
      const readyFn = app.whenReady;
      app.whenReady = () => new Promise(() => {});
      try { require(path.join(root, "main.js")); } finally { app.whenReady = readyFn; }
      assert.equal(app.getPath("userData"), profile);
      ipcMain.on("pet-command", (_, cmd) => commands.push(cmd));
      ipcMain.emit("open-settings", {}, section);
      await once(win.webContents, "did-finish-load");
      await ready();
      const focused = id => until(() => run("document.querySelector('main > section:not([hidden])')?.id === '" + id + "' && document.getElementById('settingsView').scrollTop < 24"), "focus " + id);
      await test({win, BrowserWindow, ipcMain, root, run, until, ready, state, reload, change, click,
        checkLayout, screenshot, focused, log, commands, settings, delay});
      assert.deepEqual(errors, []);
      log("PASS");
    }
    app.whenReady().then(check).then(() => app.exit(0), fail);
  }
};
