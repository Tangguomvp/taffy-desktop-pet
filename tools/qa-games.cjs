// 隔离存档、隐藏窗口，使用成品的设置 IPC 和预加载脚本，实测两窗同步、操作和结算。
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const assert = require("node:assert/strict");
const base = process.env.TAFFY_QA_ASAR || path.join(__dirname, "..");
const out = path.join(__dirname, "qa", process.env.TAFFY_QA_ASAR ? "games-packaged" : "games");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "taffy-games-"));
app.setPath("userData", profile);
app.setPath("sessionData", profile);
process.env.TAFFY_UPDATE = "0";
fs.mkdirSync(out, { recursive: true });
const logFile = path.join(out, "verify.log");
fs.writeFileSync(logFile, "");
const log = text => fs.appendFileSync(logFile, text + "\n");
fs.writeFileSync(path.join(profile, "pet-settings.json"), JSON.stringify({ soundMuted: true, walkMode: true }));
const saved = () => JSON.parse(fs.readFileSync(path.join(profile, "pet-settings.json"), "utf8"));
const errors = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const windows = [];
app.on("browser-window-created", (_, win) => {
  windows.push(win);
  win.show = win.focus = () => {};
  win.webContents.setBackgroundThrottling(false);
  win.webContents.on("console-message", event => {
    if (event.level === "error") errors.push(event.message);
  });
  win.webContents.on("preload-error", (_, file, err) => errors.push(String(err)));
});
function page(win) {
  const run = js => win.webContents.executeJavaScript(js);
  const click = selector => run("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const wait = async (condition, timeout = 20000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (errors.length) throw Error(errors.join("\n"));
      if (await run(condition)) return;
      await sleep(55);
    }
    throw Error("超时 " + condition + " " + await run("document.title"));
  };
  async function shot(name) {
    // 隐藏窗口可能一秒才绘制一次，等新布局真正提交，避免截到前一个页面。
    if (["settings","options","care-only","one-game","home","restored"].includes(name)) {
      await run("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
    }
    await sleep(340);
    const image = await win.webContents.capturePage();
    assert.ok(!image.isEmpty());
    fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
    log(name);
  }
  return { win, run, wait, click, shot };
}
async function check() {
  // 只注册实际 IPC，跳过主桌宠、托盘、全局热键和后台服务的自动启动。
  const ready = app.whenReady;
  app.whenReady = () => new Promise(() => {});
  try { require(path.join(base, "main.js")); }
  finally { app.whenReady = ready; }
  ipcMain.emit("open-studio", {}, "play");
  let p = page(windows[0]);
  const visible = n => p.wait("document.querySelectorAll('#choices button:enabled').length===" + n);
  const state = () => p.run("JSON.parse(localStorage.getItem('taffy-play-v1'))");
  const game = id => p.click("[data-game=" + id + "]");
  const fits = async () => assert.ok(await p.run(`document.body.scrollHeight <= innerHeight &&
    [...document.querySelectorAll("#panel,#gameArea,#choices button:not([hidden]),#gameArea>div")].every(e=>
    e.scrollWidth <= e.clientWidth+2 && e.scrollHeight <= e.clientHeight+2)`), "游戏区溢出");
  await visible(5);
  await sleep(580);
  await fits(); await p.shot("home");
  await p.click("#options");
  await sleep(240);
  const s = page(windows[1]);
  const toggle = id => s.click("[data-game=" + id + "]");
  const difficulty = level => s.click("[data-level=" + level + "]");
  await s.wait("document.querySelector('#gamesEnabled')?.checked && document.querySelector('main > section:not([hidden])')?.id==='playOptions'");
  await s.shot("settings");
  await difficulty("easy");
  await s.run("const pace=document.querySelector('#visitPace');pace.value='often';pace.dispatchEvent(new Event('change'))");
  await toggle("memory");
  await visible(4);
  await p.wait("document.querySelector('#mode').textContent==='轻松档'");
  await s.shot("options");
  assert.equal(saved().gameDifficulty,"easy");
  assert.equal(saved().visitPace,"often");
  assert.deepEqual(saved().hiddenGames,["memory"]);
  assert.equal(saved().walkMode,true);
  await p.click("#randomPlay");
  await p.wait("!document.querySelector('#inside').hidden");
  assert.notEqual(await p.run("document.querySelector('#inside h2').textContent"),"默契记忆");
  await p.click("#back");
  await game("fishing");
  await p.click("[data-reel]");
  await p.click("[data-pause]");
  await p.wait("document.querySelector('.pond-game').dataset.phase==='paused'");
  await s.click("#gamesEnabled");
  await visible(0);
  await p.wait("!document.querySelector('#noGames').hidden && !document.querySelector('.pond-game')");
  await p.shot("care-only");
  assert.equal(await state(),null);
  await p.click("#pickGames");
  await s.click("#gamesEnabled");
  await visible(4);
  assert.deepEqual(saved().hiddenGames,["memory"]);
  await s.click("#petJump");
  await p.click("#options");
  await s.wait("document.querySelector('main > section:not([hidden])')?.id==='playOptions'");
  await s.win.reload();
  await sleep(450);
  await s.wait("document.querySelector('[data-level=easy]')?.getAttribute('aria-pressed')==='true' && !document.querySelector('[data-game=memory]').checked");
  await toggle("memory"); await visible(5);
  await difficulty("normal");
  await p.wait("document.querySelector('#mode').textContent==='标准档'");
  p.win.setMinimumSize(800,500); p.win.setContentSize(848,570);
  await sleep(300);
  await fits(); await p.shot("compact");
  await game("rhythm"); await p.shot("rhythm-ready");
  await p.click("[data-rhythm-start]");
  await p.wait("document.querySelector('.rhythm-game').dataset.phase==='playing'");
  await p.run("window.dispatchEvent(new Event('blur'))");
  await p.wait("document.querySelector('.rhythm-game').dataset.phase==='paused'");
  await toggle("rhythm"); await visible(4);
  assert.equal(await state(),null);
  await toggle("rhythm"); await visible(5);
  for (const id of ["stars","memory","rps","fishing","rhythm"]) await toggle(id);
  await visible(0);
  assert.equal(saved().gamesEnabled,true);
  await toggle("fishing");
  await visible(1);
  await p.wait("!document.querySelector('#home').hidden && document.querySelector('[data-game=fishing]').offsetHeight>0");
  await fits(); await p.shot("one-game");
  for (const id of ["stars","memory","rps","rhythm"]) await toggle(id);
  await visible(5);
  await game("fishing");
  await p.shot("pond-ready"); await fits();
  await p.click("[data-reel]");
  await difficulty("hard");
  await p.wait("document.querySelector('#mode').textContent==='挑战档'");
  assert.match(await p.run("document.querySelector('[data-catch]').textContent"),/目标 4/);
  for(let i=0;i<6;i++){
    await p.wait("document.querySelector('.pond-game')?.dataset.phase==='bite'", 6000);
    if (i===0) await p.shot("pond");
    if (i%2) await p.click("[data-reel]");
    else await p.run("window.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space'}))");
    if (i===1) await p.shot("fish");
  }
  await p.wait("!!document.querySelector('#retry')");
  await p.shot("pond-won");
  assert.equal((await state()).fishing.wins,1);
  await p.click("#retry");
  assert.match(await p.run("document.querySelector('[data-catch]').textContent"),/目标 5/);
  await p.click("#back");
  // Windows 会把未显示的普通窗口降到约 1 fps。用同一存档和预加载脚本，
  // 在真正的离屏窗口里按画面节奏演奏。双窗口设置同步已在上面实测。
  const studio = p;
  p = page(new BrowserWindow({
    width:848, height:570, useContentSize:true, frame:false, show:false,
    webPreferences:{ offscreen:true, backgroundThrottling:false, webSecurity:false,
      contextIsolation:true, sandbox:false, preload:path.join(base,"preload.js") },
  }));
  await p.win.loadFile(path.join(base,"renderer","play.html"));
  await visible(5);
  await p.wait("document.querySelector('#mode').textContent==='挑战档'");
  await sleep(900);
  await p.shot("compact");
  await game("fishing");
  await p.click("[data-reel]");
  await p.wait("document.querySelector('.pond-game')?.dataset.phase==='bite'",6000);
  await p.shot("pond");
  await p.click("[data-reel]");
  await p.shot("fish");
  await p.click("#back");
  await game("rhythm");
  await p.shot("rhythm-ready");
  await p.click("[data-rhythm-start]");
  const strike = p.run(`new Promise(resolve => {
    let strokes=0;
    function next(){
      const lane=document.querySelector("[data-rhythm-lane][data-ready]");
      if(lane){
        const key="ASD"[Number(lane.dataset.rhythmLane)];
        if(strokes%2) lane.click();
        else window.dispatchEvent(new KeyboardEvent("keydown",{key,code:"Key"+key}));
        strokes++;
      }
      if(!document.querySelector(".rhythm-game")||strokes>80) return resolve(strokes);
      requestAnimationFrame(next);
    }
    requestAnimationFrame(next);
  })`);
  await sleep(4200);
  await fits(); await p.shot("rhythm");
  await p.wait("!!document.querySelector('#retry')",24000);
  log("演奏点击 " + await strike);
  await p.shot("rhythm-won"); await fits();
  assert.equal((await state()).rhythm.wins,1);
  assert.equal((await state()).snacks,7);
  assert.equal((await state()).bond,12);
  await p.click("#toHome");
  await p.click("#book"); await p.shot("badges"); await fits();
  assert.equal(await p.run("document.querySelectorAll('.medal.won').length"),2);
  p.win.destroy();
  p = studio;
  await toggle("stars"); await visible(4);
  p.win.reload();
  await sleep(500);
  await visible(4);
  assert.equal((await state()).rhythm.plays,1);
  assert.equal((await state()).fishing.plays,1);
  await p.shot("restored");
  assert.deepEqual(errors,[]);
  log("PASS");
}
app.whenReady().then(check).then(()=>app.exit(0)).catch(error=>{
  log(error.stack); log(errors.join("\n")); console.error(error); app.exit(1);
});
