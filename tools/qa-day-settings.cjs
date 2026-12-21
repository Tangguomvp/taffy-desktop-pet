const assert = require("node:assert/strict");
const path = require("node:path");
const settingsQa = require("./settings-qa.cjs");
settingsQa({file: __filename, section: "day", controls: ".dayBlock"}, async ({
  win, BrowserWindow, ipcMain, root, run, until, state, reload, change, click,
  screenshot, focused, log, commands, settings
}) => {
  await focused("dayOptions");
  const initial = {
    magicDraw:true, drawLevel:"normal", waveHello:true, waveSense:"normal",
    petCamera:true, photoStyle:"sakura", photoPose:"doubleHeart", dailyWishes:true,
    wishLevel:"normal", focusTimer:true, focusLength:"25", breakReminder:false, breakEvery:"40", breakKind:"rotate",
  };
  assert.deepEqual(await state(), initial);
  await screenshot("day");
  await click("#playJump");
  await focused("playOptions");
  ipcMain.emit("open-settings", {}, "day");
  await focused("dayOptions");
  assert(await run("document.getElementById('tryBreak').disabled"));
  await change("breakReminder", true);
  const custom = { drawLevel:"strict", waveSense:"eager", photoStyle:"night", photoPose:"current",
    wishLevel:"rich", focusLength:"45", breakEvery:"90", breakKind:"stretch" };
  for (const [id, value] of Object.entries(custom)) await change(id, value);
  const off = { magicDraw:false, waveHello:false, petCamera:false, dailyWishes:false, focusTimer:false, breakReminder:false };
  for (const id of Object.keys(off)) {
    await change(id,false);
    assert(await run("Array.from(document.querySelectorAll('#dayOptions .dayBlock')).every(row=>Array.from(row.querySelectorAll('select,[data-day]')).every(el=>el.disabled!==row.querySelector('input').checked))"));
  }
  await reload();
  assert.deepEqual(await state(), { ...initial,...custom,...off });
  assert(await run("document.querySelector('#dailyCard .wish-progress').textContent==='已暂停'"));
  assert(await run("Array.from(document.querySelectorAll('#dayOptions select,#dayOptions [data-day]')).every(el=>el.disabled)"));
  for(const id of Object.keys(off)) await change(id,true);
  await reload();
  assert.deepEqual(await state(), { ...initial, ...custom, breakReminder:true });
  assert.equal(settings().visitPace, "quiet");
  assert.equal(settings().soundMuted, true);
  assert.deepEqual(settings().hiddenGames, ["rps"]);
  log("Six switches and eight preferences persisted and restored");
  win.setSize(400,560);
  await click("#dayJump");
  await focused("dayOptions");
  await screenshot("compact");
  for(const button of ["tryDraw","tryWave","tryPhoto","toggleFocus","tryBreak"]) await click("#" + button);
  await until(() => commands.length === 5, "preview IPC");
  assert.deepEqual(commands,["day-draw","day-wave","day-photo","day-focus","day-break"]);
  await run("document.getElementById('tryPhoto').scrollIntoView({block:'center'})");
  await screenshot("camera");
  const writer = new BrowserWindow({ show:false, webPreferences: { preload:path.join(root,"preload.js"), contextIsolation:true, nodeIntegration:false } });
  await writer.loadFile(path.join(root, "renderer", "settings.html"));
  const write = code => writer.webContents.executeJavaScript(code);
  await write("localStorage.setItem('taffy-focus-v1',JSON.stringify({minutes:45,end:Date.now()+750000}))");
  await until(()=>run("document.getElementById('toggleFocus').textContent==='暂停专注' && !document.getElementById('focusBar').hidden"),"running focus");
  await click("#toggleFocus");
  await write("localStorage.setItem('taffy-focus-v1',JSON.stringify({minutes:45,paused:744000}))");
  await until(()=>run("document.getElementById('toggleFocus').textContent==='继续专注' && document.getElementById('focusText').textContent.includes('12:24')"),"paused focus");
  await screenshot("focus");
  await click("#stopFocus");
  await until(()=>commands.length===7,"focus commands");
  assert.deepEqual(commands.slice(5),["day-focus","day-stop"]);
  log("Preview commands, focus refresh and pause passed");

  await click("#dailyCard summary");
  await run("document.getElementById('dayOptions').scrollIntoView({block:'start'})");
  await write("(async()=>{const {noteWish}=await import('./daily-wishes.mjs');localStorage.setItem('taffy-play-v1','untouched');for(const type of ['head','body','outfit','body','body'])noteWish(type,{dailyWishes:true,wishLevel:'rich'});})()");
  await until(()=>run("document.querySelector('.wish-progress').textContent==='已盖章' && document.querySelectorAll('.wish-stickers .earned').length===1"),"stamped");
  await screenshot("wishes");
  await click(".wish-remove");
  await click(".wish-cancel");
  assert(await run("document.querySelector('.wish-confirm').hidden && document.querySelectorAll('.wish-stickers .earned').length===1"));
  await click(".wish-remove");
  await click(".wish-yes");
  assert(await write("localStorage.getItem('taffy-play-v1')==='untouched' && localStorage.getItem('taffy-daily-wishes-v1')===null"));
  writer.destroy();
});
