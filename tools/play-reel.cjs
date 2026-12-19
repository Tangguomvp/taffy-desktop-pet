// 无声操作演示。独立的临时存档，直接录制游乐屋窗口，不采集桌面内容。
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const fs = require("node:fs");
const dir = path.join(__dirname, "demo");
const wait = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.whenReady().then(async () => {
  fs.mkdirSync(dir, {recursive:true});
  const win = new BrowserWindow({width:980,height:660,show:false,frame:false,useContentSize:true,
    webPreferences:{partition:"play-reel", contextIsolation:true,backgroundThrottling:false,offscreen:true,
      preload:path.join(__dirname,"qa-preload.js"), webSecurity:false}});
  const wc = win.webContents;
  const js = script => wc.executeJavaScript(script);
  const click = sel => js(`document.querySelector("${sel}").click()`);
  const until = async sel => {
    for (let i=0;i<200;i++) {
      if (await js(`!!document.querySelector("${sel}")`)) return;
      await wait(100);
    }
    throw Error(sel);
  };
  let last;
  wc.on("paint",(_,rect,frame)=>{ last=frame; });
  await win.loadFile(path.join(process.env.TAFFY_QA_ASAR || path.join(__dirname, ".."),"renderer","play.html"));
  await until("[data-game]:enabled");
  await wait(750);
  if (!last) last = await wc.capturePage();
  const ff = spawn("ffmpeg",["-v","error","-y","-f","rawvideo","-pix_fmt","bgra","-s","980x660","-r","24","-i","-",
    "-an","-vcodec","libx264","-preset","veryfast","-pix_fmt","yuv420p","-crf","16","-movflags","+faststart",
    path.join(dir,"playroom.mp4")],{windowsHide:true,stdio:["pipe","ignore","inherit"]});
  const result = once(ff,"close");
  let error, frame = 0, previous, bitmap;
  ff.stdin.on("error",e => error=e);
  const begin = Date.now();
  const timer = setInterval(()=>{
    if (error || ff.stdin.writableNeedDrain) return;
    if (previous !== last) { bitmap = last.toBitmap(); previous = last; }
    if (bitmap.length !== 980*660*4) {error=Error("frame size"); return; }
    while (frame*1000/24 < Date.now()-begin) {
      frame++;
      if (!ff.stdin.write(bitmap)) break;
    }
  },12);
  try {
    // 固定演示局的随机序列，让每次录制的出拳、星星轨道和动作一致。
    await js("Math.random=()=>.1;void 0");
    await wait(1250);
    await click("[data-care=head]");
    await wait(2300);
    const {x,y} = await js("(()=>{const r=document.querySelector('[data-care=feed]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    const mouse=(type,t)=>wc.sendInputEvent({type,button:"left",clickCount:1,
      x:Math.round(x+(231-x)*t+65*Math.sin(Math.PI*t)),y:Math.round(y+(259-y)*t),
      modifiers:type==="mouseUp"?[]:["leftButtonDown"]});
    mouse("mouseDown",0);
    for(let i=1;i<=25;i++){await wait(32);mouse("mouseMove",i/25);}
    mouse("mouseUp",1);
    await wait(2550);
    await click("[data-game=stars]");
    await wait(1370);
    await click(".stars-start");
    const start = Date.now();
    for(const [index,lane] of [0,1,2,3,4,5,1].entries()) {
      await wait(Math.max(0,start+(index ? 1620+index*755 : 950)-Date.now()));
      await js(`(()=>{const c=document.querySelector(".stars-game canvas"),r=c.getBoundingClientRect();
        c.dispatchEvent(new PointerEvent('pointermove',{clientX:r.x+r.width*${(38+lane*66)/420},clientY:r.y+r.height*.85,isPrimary:true}))})()`);
    }
    await wait(1150);
    await click("#back");
    await wait(500);
    await click("[data-game=memory]");
    await wait(950);
    await click("[data-primary]");
    await until("[data-phase=answer]");
    for(const move of ["doubleHeart","wave"]){
      await wait(600);
      await click("[data-move="+move+"]");
    }
    await until("[data-phase=passed]");
    await wait(1350);
    await click("#back");
    await wait(550);
    await click("[data-game=rps]");
    for(let i=0;i<2;i++){
      if(i) await click("[data-primary]");
      await wait(930);
      await click("[data-move=paper]");
      await until(i?"#result":"[data-phase=revealed]");
      await wait(i?2350:1550);
    }
    await click("#toHome");
    await wait(450);
    await click("#tricks");
    await wait(950);
    await click("[data-level='1']");
    await wait(5320);
  } finally {
    clearInterval(timer);
    ff.stdin.end();
    const [code] = await result;
    if (error || code) throw error || Error(code);
    win.destroy();
  }
}).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
