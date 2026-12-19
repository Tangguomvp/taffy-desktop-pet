// 隐藏窗口共享独立内存分区，走真实的 UI 点击、模型拾取和存档同步。
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const out = path.join(__dirname, "qa", "play");
fs.mkdirSync(out, { recursive: true });
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const base = process.env.TAFFY_QA_ASAR || path.join(__dirname, "..");
const log = msg => fs.appendFileSync(path.join(out, "verify.log"), msg + "\n");
async function open(file, width, height) {
  const win = new BrowserWindow({
    width, height, useContentSize:true, show:false, transparent:file === "index", frame:false,
    webPreferences:{ preload:path.join(__dirname, "qa-preload.js"), contextIsolation:true, webSecurity:false,
      partition:"play-test", backgroundThrottling:false, offscreen:true },
  });
  const wc = win.webContents;
  wc.on("console-message", e => {
    if (e.level === "error") { errors.push(e.message); log(e.message); }
  });
  const run = code => wc.executeJavaScript(code);
  const wait = async (cond, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (errors.length) throw Error(errors.join("\n"));
      if (await run(cond)) return;
      await sleep(80);
    }
    throw Error("Timeout " + cond + " " + await run("document.body.innerText"));
  };
  const shot = async name => {
    await sleep(160);
    const image = await wc.capturePage();
    assert.ok(!image.isEmpty());
    fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
    log(name);
  };
  const load = () => win.loadFile(path.join(base, "renderer", file + ".html"));
  await load();
  return { win, run, wait, shot, load };
}
async function check() {
  fs.writeFileSync(path.join(out, "verify.log"), "play QA\n");
  const { win, run, wait, shot, load } = await open("play", 976, 669);
  const ready = "!document.querySelector('[data-game]').disabled";
  const click = selector => run(`document.querySelector("${selector}").click()`);
  const state = () => run("JSON.parse(localStorage.getItem('taffy-play-v1'))");
  const present = selector => wait(`!!document.querySelector("${selector}")`);
  const tap = y => run(`((c)=>{const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent("click", {clientX:b.x+b.width/2,clientY:b.y+b.height*${y}}))})(document.querySelector('#petScene canvas'))`);
  await wait(ready);
  await sleep(1000);
  await shot("playroom");
  const noOverflow = async () => assert.equal(await run("document.body.scrollHeight<=innerHeight && document.body.scrollWidth<=innerWidth && document.querySelector('footer').getBoundingClientRect().bottom <= innerHeight"),true);
  await noOverflow();
  await tap(.32);
  assert.equal((await state()).pats, 1);
  await sleep(2000);
  await tap(.52);
  assert.equal((await state()).bond, 2);
  await sleep(2000);
  await click("[data-care=feed]");
  assert.equal((await state()).snacks, 2);
  await sleep(510);
  await shot("feed");
  // 鼠标按下及放开都走 Chromium 的指针捕获，拖到窗帘上不能消费。
  const drag = async target => {
    const [from, to] = await run(`(() => {
      const box = document.querySelector('#petScene').getBoundingClientRect();
      const button = document.querySelector('[data-care=feed]').getBoundingClientRect();
      return [[button.x+button.width/2,button.y+button.height/2],
        [box.x+box.width*${target},box.y+box.height*.32]].map(([x,y])=>({x:Math.round(x),y:Math.round(y)}));
    })()`);
    const send = (type, p) => win.webContents.sendInputEvent({type,...p,button:'left',clickCount:1,
      modifiers: type === "mouseDown" || (type === "mouseMove" && p === to) ? ["leftButtonDown"] : [] });
    send("mouseMove",from); send("mouseDown",from);
    await sleep(100);
    send("mouseMove",to);
    await wait("!!document.querySelector('#dragFish')",1500);
    send("mouseUp",to);
    await wait("!document.querySelector('#dragFish')",1500);
  };
  await sleep(1400);
  await drag(.05);
  assert.equal((await state()).snacks,2);
  await drag(.5);
  assert.equal((await state()).snacks,1);
  log("drag pass");
  await click("[data-game=stars]");
  await shot("play-stars");
  await click(".stars-start");
  await sleep(2950);
  await shot("catching");
  await click(".stars-pause");
  await wait("!document.querySelector('.stars-start').closest('[hidden]')",2000);
  await click(".stars-start");
  await wait("!!document.querySelector('#result')",38000);
  assert.equal((await state()).stars.plays, 1);
  await shot("stars-end");
  await click("#retry");
  await click("#back");
  await click("#tricks");
  await click("[data-level='1']");
  await sleep(2830);
  assert.match(await run("document.querySelector('#speech').textContent"), /碰到/);
  await click("[data-game=memory]");
  await shot("memory-start");
  for (let length=2; length<=5; length++) {
    await click("[data-primary]");
    const seq = [];
    for (let i=0;i<length;i++) {
      await wait(`document.querySelector(".duel-arena").innerText.includes("第 ${i+1} 个")`,3500);
      seq.push(await run("document.querySelector('.duel-cards .is-active').dataset.move"));
      if (length===2 && i===0) { await sleep(400); await shot("play-memory"); }
    }
    await present("[data-phase=answer]");
    for (const move of seq) await click("[data-move=" + move + "]");
  }
  await present("#result");
  assert.equal((await state()).memory.best, 100);
  await sleep(960);
  await shot("won");
  await click("#toHome");
  await run("window.qaRandom = Math.random; Math.random = () => .1; void 0");
  await click("[data-game=rps]");
  await click("[data-move=paper]");
  await present("[data-phase=revealed]");
  await sleep(380);
  await shot("play-rps");
  await click("[data-primary]");
  await click("[data-move=paper]");
  await present("#result");
  await run("Math.random = window.qaRandom; void 0");
  assert.equal((await state()).rps.wins,1);
  const saved = await state();
  await load();
  await wait(ready);
  assert.deepEqual(await state(),saved);
  await click("#book");
  await shot("book");
  await noOverflow();
  assert.equal(await run("document.querySelectorAll('.medal').length"),10);
  await click("#back");
  win.setContentSize(848,570);
  await shot("small");
  await noOverflow();
  await click("[data-game=memory]");
  await shot("small-memory");
  await click("#back");
  const pet = await open("index",360,560);
  await pet.wait("document.getElementById('loader').hidden");
  await sleep(410);
  for (const x of [139,220,139,220,139,220]) {
    await pet.run(`window.dispatchEvent(new PointerEvent('pointermove',{clientX:${x},clientY:218}))`);
    await sleep(115);
  }
  await pet.shot("desktop-pat");
  assert.equal((await state()).pats,2);
  await sleep(2050);
  await pet.run("window.dispatchEvent(new MouseEvent('contextmenu',{clientX:180,clientY:218}))");
  await pet.wait("!document.getElementById('menu').hidden",2000);
  await pet.shot("desktop-menu");
  await pet.run("document.querySelector('[data-act=feed]').click()");
  await wait(`document.querySelector('#snacks').textContent === '×${saved.snacks-1}'`,2400);
  assert.equal((await state()).bond, saved.bond+4);
  // 让另一个窗口切换真实的服装，再拍下舞台，检查装扮同步。
  await pet.run("window.__qaEmitTray({cmd:'apply-outfit',id:'outing'})");
  await pet.wait("__petDebug().outfit==='outing' && !__petDebug().outfitLoading");
  await wait("localStorage.getItem('taffy-outfit') === 'outing'");
  await sleep(1550);
  await shot("outfit");
  // 先触发 pagehide，给离屏渲染器时间释放 WebGL 资源，再退出 Electron。
  await Promise.all([pet.win.loadURL("about:blank"), win.loadURL("about:blank")]);
  await sleep(250);
  assert.deepEqual(errors,[]);
  pet.win.destroy();
  win.destroy();
}
app.whenReady().then(check).then(() => {
  log("PASS");
  app.exit(0);
}).catch(e => {
  log(String(e.stack));
  process.exitCode = 1;
  console.error(e);
  app.exit(1);
});
