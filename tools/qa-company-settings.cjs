const assert = require("node:assert/strict");
const path = require("node:path");
const settingsQa = require("./settings-qa.cjs");
settingsQa({file: __filename, section: "companion", controls: ".companionPrefs"}, async ({
  win, BrowserWindow, ipcMain, root, run, until, state, reload, change, click,
  screenshot, focused, log, commands, settings
}) => {
  await focused("companionOptions");
  const initial = {
    handHold:true, handDelay:"normal", autoSeat:true, seatDelay:"normal", seatSwing:"gentle",
    touchZones:true, touchScale:"normal", personality:"gentle", emotionStrength:"normal",
    memories:true, memoryMode:"daily",
  };
  assert.deepEqual(await state(), initial);
  await screenshot("companion");
  await click("#playJump");
  await focused("playOptions");
  ipcMain.emit("open-settings", {}, "companion");
  await focused("companionOptions");
  await click("#tryHand");
  await click("#trySeat");
  await until(() => commands.length === 2, "preview IPC");
  assert.deepEqual(commands, ["hand-invite", "seat-toggle"]);

  const custom = { handDelay:"long", seatDelay:"soon", seatSwing:"lively", touchScale:"wide", personality:"shy", emotionStrength:"rich", memoryMode:"milestones" };
  for (const [id, value] of Object.entries(custom)) await change(id, value);
  const disabled = { handHold:false, autoSeat:false, touchZones:false, personality:"off", memories:false };
  for (const [id, value] of Object.entries(disabled)) await change(id, value);
  await reload();
  assert.deepEqual(await state(), { ...initial, ...custom, ...disabled });
  assert(await run("['handDelay','tryHand','seatDelay','seatSwing','trySeat','touchScale','emotionStrength','memoryMode'].every(id=>document.getElementById(id).disabled)"));
  for (const id of Object.keys(disabled)) await change(id, custom[id] ?? initial[id]);
  await reload();
  assert.deepEqual(await state(), { ...initial, ...custom });
  assert.equal(settings().visitPace, "quiet");
  assert.equal(settings().soundMuted, true);
  assert.deepEqual(settings().hiddenGames, ["rps"]);
  log("Five independent settings persisted and restored");
  win.setSize(400, 560);
  await click("#companionJump");
  await focused("companionOptions");
  await screenshot("compact");
  await click("#companionOptions a[href='#memoryBook']");
  await until(() => run("document.querySelector('#memoryBook').open"), "show book");

  // 第二个隐藏窗口作为桌宠写入端，验证真实跨窗口 storage 通知。
  const writer = new BrowserWindow({ show:false, webPreferences: { preload:path.join(root,"preload.js"), contextIsolation:true, nodeIntegration:false } });
  await writer.loadFile(path.join(root, "renderer", "settings.html"));
  await writer.webContents.executeJavaScript("(async()=>{ const {remember}=await import('./companion-memory.mjs'); const prefs={memories:true,memoryMode:'daily'}; localStorage.setItem('taffy-play-v1','untouched'); remember('hold',prefs); remember('hug',prefs,{requested:true}); remember('outfit',prefs,{outfit:'maid'}); remember('game',prefs,{game:'rhythm',won:true}) })()");
  await until(() => run("document.querySelector('#memoryFavorites').textContent.includes('猫爪节拍') && document.querySelector('#memoryDays').textContent.includes('1 天')"), "live memory");
  await run("document.querySelector('#memoryBook').scrollIntoView({block:'start'})");
  await screenshot("book");
  // 截获导出内容，不触发系统保存对话框。
  const exported = await run(`(async()=>{
    const create = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
    let blob, filename;
    try {
      URL.createObjectURL = file => { blob = file; return create.call(URL, file); };
      HTMLAnchorElement.prototype.click = function(){ filename = this.download; };
      document.querySelector('#exportMemories').click();
      return {filename, content:await blob.text()};
    } finally { URL.createObjectURL = create; HTMLAnchorElement.prototype.click = click; }
  })()`);
  assert.equal(exported.filename, "小菲的回忆册.json");
  assert.equal(JSON.parse(exported.content).favoriteGame, "猫爪节拍");
  assert(!exported.content.includes("untouched"));
  await click("#memoryEntries button[aria-label='重播第一次牵手']");
  await until(() => commands[2] === "memory-play:hold", "memory IPC");
  await change("memories", false);
  assert(await run("document.querySelector('#memoryEntries button').disabled"));
  await click("#clearMemories");
  await screenshot("clear");
  await click("#cancelClear");
  assert(await run("document.querySelector('#memoryEntries').children.length>0"));
  await click("#clearMemories");
  await click("#confirmClear");
  assert(await run("!document.querySelector('#clearDialog').open && !document.querySelector('#memoryEntries').children.length && localStorage.getItem('taffy-play-v1')==='untouched'"));
  assert.equal(await writer.webContents.executeJavaScript("localStorage.getItem('taffy-companion-memory-v1')"), null);
  writer.destroy();
});
