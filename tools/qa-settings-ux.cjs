const assert = require("node:assert/strict");
const settingsQa = require("./settings-qa.cjs");

settingsQa({file: __filename, section:"pet"}, async ({
  win, run, until, reload, change, click, screenshot, focused, checkLayout, log, settings, delay
}) => {
  const key = (key, ctrlKey = false) => run("document.dispatchEvent(new KeyboardEvent('keydown'," + JSON.stringify({key,ctrlKey,bubbles:true,cancelable:true}) + "))");
  const search = async term => {
    await key("f", true);
    assert.equal(await run("document.activeElement.id"),"find");
    await run("(()=>{const el=document.getElementById('find'); el.value="+JSON.stringify(term)+"; el.dispatchEvent(new Event('input'))})()");
    assert(await run("!document.getElementById('matches').hidden"));
  };
  const font = size => run("(()=>{const el=document.getElementById('uiFont');el.value='"+size+"';el.dispatchEvent(new Event('change'))})()");
  const active = () => run("document.activeElement.id");
  const pages = ["pet","companion","play","day","service","info"];
  await focused("petOptions");
  assert(await run("document.querySelector('header img').naturalWidth > 0"));
  await screenshot("home");
  await search("声音");
  assert.deepEqual(await run("Array.from(document.querySelectorAll('#matches button'),e=>e.id)"),["match-soundMuted","match-soundVolume","match-soundVoice"]);
  await screenshot("search");
  await key("ArrowDown");
  assert.equal(await run("document.querySelector('#matches > :nth-child(2)').getAttribute('aria-selected')"),"true");
  await key("Escape");
  assert(await run("document.querySelector('#matches').hidden"));
  await search("拍照");
  await key("Enter");
  assert.equal(await active(),"petCamera");
  assert(await run("document.activeElement.closest('.spotlight')!==null"));
  await search("拍照动作");
  await key("Enter");
  assert.equal(await active(),"photoPose");
  await change("petCamera",false);
  await search("照片样式");
  await key("Enter");
  assert.equal(await active(),"petCamera");
  await change("petCamera",true);
  await search("钓鱼");
  await key("Enter");
  assert(await run("document.activeElement.hasAttribute('data-game')"));
  await search("抱抱");
  await key("Enter");
  assert.equal(await active(),"hugPace");
  await change("visitMode","off");
  await search("抱抱");
  await key("Enter");
  assert.equal(await active(),"visitMode");
  assert(await run("document.getElementById('saveStatus').textContent.includes('先开启')"));
  await change("visitMode","come");
  await search("回忆册");
  await key("Enter");
  assert(await run("document.querySelector('#memoryBook').open"));
  await search("zzzzzz");
  assert(await run("document.querySelector('#matches p')!==null"));
  await key("Escape");
  log("Search keyboard, targeted focus, disabled groups, memory and empty results passed");
  await click("#petJump");
  await change("soundMuted",false);
  await run("(()=>{const el=document.getElementById('soundVolume');el.value='0.45';el.dispatchEvent(new Event('input'))})()");
  assert.equal(await run("document.getElementById('soundVolumeValue').textContent"),"45%");
  await run("document.getElementById('soundVolume').dispatchEvent(new Event('change'))");
  await until(()=>settings().soundVolume===0.45,"volume persisted");
  // 无桌宠时主进程不会打开窗口或改变其尺寸，验证当前档位和焦点。
  await run("document.querySelector('#sizes button:nth-child(3)').focus()");
  await click("#sizes button:nth-child(3)");
  await delay(80);
  assert(await run("document.activeElement.matches('#sizes button[aria-pressed=true]')"));
  assert(await run("!document.getElementById('saveStatus').hidden"));
  await font(19);
  await reload();
  await focused("petOptions");
  assert.equal(await run("getComputedStyle(document.documentElement).fontSize"),"19px");
  assert.equal(await run("document.getElementById('soundVolumeValue').textContent"),"45%");
  await screenshot("large");
  for (const [width,height] of [[840,800],[700,650],[600,640],[400,560]]) {
    win.setSize(width,height);
    await delay(90);
    for (const size of [15,17,19]) {
      await font(size);
      for (const page of pages) {
        await click("#"+page+"Jump");
        await focused(page+"Options");
        assert.equal(await run("document.querySelector('nav a[aria-current]').id"),page+"Jump");
        try { await checkLayout(); }
        catch (e) { log("layout "+[width,height,size,page].join(", ")); throw e; }
      }
    }
    log(width+" x "+height+" all pages and font sizes passed");
  }
  await click("#petJump");
  await reload();
  await screenshot("compact");
  await search("游戏");
  await screenshot("compact-search");
  await key("Escape");
  assert.deepEqual(settings().hiddenGames,["rps"]);
});
