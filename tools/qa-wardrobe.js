// 真实 Electron 渲染窗口，使用内存分区，避免改写桌宠的换装偏好。
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const out = path.join(__dirname, "qa", "wardrobe");
fs.mkdirSync(out, { recursive: true });
const log = message => fs.appendFileSync(path.join(out, "verify.log"), message + "\n");

const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function check() {
  const win = new BrowserWindow({
    width: 860, height: 608, useContentSize: true, show: false,
    webPreferences: {
      partition: "wardrobe-test", preload: path.join(__dirname, "qa-preload.js"),
      contextIsolation: true, backgroundThrottling: false, offscreen: true,
    },
  });
  win.webContents.on("console-message", event => {
    if (event.level === "error") errors.push(event.message);
  });
  const run = code => win.webContents.executeJavaScript(code);
  const wait = async condition => {
    for (let i = 0; i < 250; i++) {
      if (errors.length) throw Error(errors.join("\n"));
      if (await run(condition)) return;
      await sleep(80);
    }
    throw Error("超时 " + condition);
  };
  const shot = async name => {
    await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    await sleep(120);
    const image = await win.webContents.capturePage();
    assert.ok(!image.isEmpty());
    fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
  };
  const root = process.env.TAFFY_QA_ASAR || path.join(__dirname, "..");
  const load = (file, query) => win.loadFile(path.join(root, "renderer", file), { query });
  const ready = "!document.querySelector('#apply').disabled";
  const item = id => "document.querySelector('#list [data-id=" + JSON.stringify(id) + "]').click()";
  const emit = id => "window.__qaEmitTray({cmd:'apply-outfit',id:" + JSON.stringify(id) + "})";
  const settled = id => "!__petDebug().outfitLoading && __petDebug().outfit===" + JSON.stringify(id);
  const scrub = "const bar=document.querySelector('#seek');bar.value=400;bar.dispatchEvent(new Event('input'))";
  await load("studio.html", { mode: "outfits" });
  await wait(ready);
  assert.equal(await run("document.querySelectorAll('#list button').length"), 9);
  assert.equal(await run("document.querySelectorAll('#pair optgroup option').length"), 32);
  assert.ok(await run("document.querySelector('#actionTools').hidden"));
  await run(["maid", "nurse", "outing", "green"].map(item).join(";"));
  await wait(ready);
  await sleep(550);
  assert.equal(await run("document.querySelector('#label').textContent"), "四叶草绿");
  await shot("green");
  await run(item("xmas"));
  await wait(ready);
  await run("{const s=document.getElementById('pair');s.value='cheer';s.dispatchEvent(new Event('change'));" + scrub + "}");
  await shot("outfits");
  assert.equal(await run("document.querySelector('#seek').value"), "400");
  assert.equal(await run("localStorage.getItem('taffy-outfit')"), null);
  await load("index.html");
  await wait("document.querySelector('#loader')?.hidden && !!window.__petDebug");
  await run(["xmas", "nurse", "sky"].map(emit).join(";"));
  await wait(settled("sky"));
  await sleep(600);
  assert.equal(await run("__petDebug().model"), "1883");
  for (const id of ["nurse", "outing", "maid", "xmas", "green", "1883", "maid"]) {
    await run(emit(id));
    await wait(settled(id));
    assert.equal(await run("localStorage.getItem('taffy-outfit')"), id);
    assert.equal(await run("__petDebug().model"), id === "green" ? "1883" : id);
  }
  await run("window.__qaEmitTray({cmd:'play-action',motion:'cheer'})");
  await wait("__petDebug().gesture==='cheer'");
  await sleep(1100);
  await shot("desktop");
  const pose = await run("__petDebug()");
  // 猫爪是双手向前，Y 轴镜像旋转。较低那只手的 Z 轴在这个相位会过零。
  assert.equal(pose.gesture, "cheer");
  assert.ok(pose.armL.y < -0.45 && pose.armR.y > 0.45, JSON.stringify([pose.armL, pose.armR]));
  const extra = ["highFive", "peekaboo", "eureka", "offer", "puzzled", "balance", "curtsy", "shuffle", "sneeze", "groove"];
  const hearts = ["doubleHeart", "singleHeart"];
  const interactions = ["blowKiss", "askHug", "rubEyes"];
  const classic = [...hearts, "kittenPaws", "pinkyPromise", "twinkle"];
  const cute = [...classic, ...interactions];
  for (const id of [...cute, ...extra]) {
    const field = cute.includes(id) || extra.indexOf(id) < 5 ? "gesture" : "action";
    await run("window.__qaEmitTray({cmd:'play-action',motion:" + JSON.stringify(id) + "})");
    await wait("__petDebug()." + field + "===" + JSON.stringify(id));
    if (hearts.includes(id)) {
      await wait("__petDebug().wink > .80");
      const face = await run("__petDebug()");
      assert.ok(Math.abs(face.head.z) > .11, id);
      assert.ok(face.sleep.blink < .1, id);
      await shot(id + "-desktop");
      await wait("__petDebug().wink < .10");
    } else if (id === "blowKiss") {
      await wait("__petDebug().pout > .72");
      await shot("kiss-lips");
      await wait("__petDebug().wink > .85");
      await shot("kiss-flight");
    } else if (id === "askHug") {
      await sleep(2080);
      await shot("hug-open");
      await run("__petDebug.tap()");
      await wait("__petDebug().hugging");
      await sleep(940);
      await shot("hug-heart");
      await run("__petDebug.tap()");
      assert.equal(await run("__petDebug().hugging"), true);
    } else if (id === "rubEyes") {
      await wait("__petDebug().sleep.blink > .95");
      await sleep(490);
      await shot("rub-eyes");
      assert.equal(await run("__petDebug().hugging"), false);
      await wait("__petDebug().sleep.blink < .15");
    } else if (id === "sneeze") await wait("__petDebug().sleep.blink > .65");
    else await sleep(id === "offer" ? 1580 : 230);
    const current = await run("__petDebug()");
    for (const bone of [current.armL, current.armR, current.head]) {
      assert.ok(Object.values(bone).every(Number.isFinite), id);
    }
    if (id === "offer" || id === "sneeze") await shot(id);
  }
  await load("studio.html", { mode: "actions" });
  await wait(ready + " && document.querySelector('#pair').value==='maid'");
  await run(item("cheer"));
  await sleep(3100);
  assert.equal(await run("document.querySelector('#list button.active').dataset.id"), "cheer");
  await run("{" + scrub + "}");
  await shot("actions");
  await run("document.querySelector('#stage').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))");
  await shot("rotate");
  await run("document.querySelector('#front').click()");
  const active = "document.querySelector('#list button.active').dataset.id";
  const toggle = "document.querySelector('#playlist').click()";
  await run("{const s=document.querySelector('#group');s.value='new';s.dispatchEvent(new Event('change'));}");
  assert.deepEqual(await run("Array.from(document.querySelectorAll('#list button'),b=>b.dataset.id)"), [...interactions,...classic,...extra]);
  await run(item('highFive'));
  assert.equal(await run(active), "highFive");
  await run(toggle);
  await wait(active + "==='peekaboo'");
  await run(toggle);
  assert.equal(await run("document.querySelector('#playlist').getAttribute('aria-pressed')"), "false");
  await run(item("offer") + ";{" + scrub.replace("=400", "=550") + "}");
  await shot("expanded");
  assert.equal(await run(active), "offer");
  assert.equal(await run("document.querySelector('#seek').value"), "550");
  await run("{const s=document.querySelector('#group');s.value='cute';s.dispatchEvent(new Event('change'));}");
  assert.deepEqual(await run("Array.from(document.querySelectorAll('#list button'),b=>b.dataset.id)"), cute);
  assert.deepEqual(await run("Array.from(document.querySelectorAll('#list .number'),n=>n.textContent)"), ["05","06","07","08","09","30","31","32"]);
  assert.equal(await run(active), "doubleHeart");
  const detail = "document.getElementById('detail').click()";
  await run(detail);
  for (const [i, phase] of [520, 480, 340, 400, 610, 614, 490, 414].entries()) {
    await run(item(cute[i]) + ";{" + scrub.replace("=400", "=" + phase) + "}");
    await shot(cute[i]);
    const lenses = await run("Array.from(document.querySelectorAll('.hand-lens:not([hidden]) canvas'), c => c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3 && v>100))");
    assert.deepEqual(lenses, ["kittenPaws","twinkle","askHug"].includes(cute[i]) ? [true, true] : [true]);
    if (i === 0) assert.equal(await run("document.querySelector('.hand-lens:not([hidden]) figcaption').textContent"), "双手");
  }
  await run(detail);
  assert.ok(await run("!document.querySelector('.hand-lens:not([hidden])')"));
  assert.deepEqual(errors, []);
  win.destroy();
}

app.whenReady().then(check).then(() => {
  log("PASS " + new Date().toISOString());
  app.exit(0);
}).catch(error => {
  log("FAIL " + error.stack);
  app.exit(1);
});
