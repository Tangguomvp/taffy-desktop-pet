// 只合成桌宠窗口与演示背景，不抓取用户桌面。移动距离取自桌宠实际发送的步进值。
const { app, ipcMain, BrowserWindow, nativeImage } = require("electron");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs"), path = require("node:path");
const out = path.join(__dirname,"demo");
fs.mkdirSync(out, { recursive:true });
const cling = process.argv.includes("--cling");
const sleep = ms=>new Promise(r=>setTimeout(r,ms));
app.commandLine.appendSwitch("force-device-scale-factor","1");
async function record(){
  const w=1080,h=660,sw=400,sh=618;
  const make = (width,height,alpha)=>new BrowserWindow({
    width,height,frame:false,show:false,transparent:alpha,
    webPreferences:{offscreen:true,backgroundThrottling:false,partition:"demo-visit",webSecurity:false,
      contextIsolation:true,preload:path.join(__dirname,"qa-preload.js")}});
  const board=make(w,h,false);
  let stillBg;
  board.webContents.on("paint",(_e,_r,img)=>{stillBg=img;});
  await board.loadFile(path.join(__dirname,"affection-demo.html"));
  if (cling) await board.webContents.executeJavaScript("document.querySelector('main p').textContent='求抱抱 · 送飞吻 · 困了揉揉眼睛'");
  await board.webContents.executeJavaScript("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))");
  await sleep(550);
  const pic=await board.webContents.capturePage();
  const bg=(pic.isEmpty()?stillBg:pic).toBitmap();
  if(bg.length!==w*h*4)throw Error(JSON.stringify({length:bg.length,actual:pic.getSize(),paint:stillBg?.getSize()}));
  const pet=make(sw,sh,true),wc=pet.webContents;
  board.destroy();
  const js = src=>wc.executeJavaScript(src);
  let latest, last, bitmap, dx=0;
  ipcMain.on("qa-position",(_e,next)=>dx=next);
  wc.on("paint",(_e,_r,im)=>{latest=im});
  const until=async cond=>{
    for(let i=0;i<240;i++){if(await js(cond)) return; await sleep(70);}
    throw Error("timeout "+cond);
  };
  await pet.loadFile(path.join(process.env.TAFFY_QA_ASAR || path.join(__dirname,".."),"renderer","index.html"));
  await until("document.getElementById('loader').hidden");
  await sleep(850);
  if (!latest || latest.toBitmap().length!==sw*sh*4)throw Error("pet: "+JSON.stringify(latest?.getSize()));
  const ff=spawn("ffmpeg",["-loglevel","error","-y","-f","rawvideo","-pix_fmt","bgra","-s",w+"x"+h,"-r","24","-i","-",
    "-vcodec","libx264","-preset","veryfast","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",path.join(out,cling?"cling.mp4":"affection.mp4")],
    {windowsHide:true,stdio:["pipe","ignore","inherit"]});
  const finished=once(ff,"close");
  let problem,frames=0;
  ff.stdin.on("error",e=>problem=e);
  const start=Date.now();
  function compose(){
    const buf=Buffer.from(bg);
    const left=36+dx,top=9;
    for (let y=-14;y<15;y++) for(let x=-88;x<89;x++){
      const a=Math.max(0,1-x*x/7744-y*y/196)*.25;
      const p=4*((612+y)*w+left+sw/2+x);
      for(let c=0;c<3;c++)buf[p+c]=buf[p+c]*(1-a)+[64,50,130][c]*a;
    }
    if(latest!==last){last=latest;bitmap=latest.toBitmap();}
    for(let j=0;j<sh;j++){
      let target=4*((top+j)*w+left);
      for(let i=j*sw*4;i<(j+1)*sw*4;i+=4,target+=4){
        if(!bitmap[i+3]) continue;
        const remain=1-bitmap[i+3]/255;
        for(let k=0;k<3;k++)buf[target+k]=Math.min(255,bitmap[i+k]+buf[target+k]*remain);
      }
    }
    return buf;
  }
  const timer=setInterval(()=>{
    if(problem||!latest||ff.stdin.writableNeedDrain||frames>=24*(Date.now()-start)/1000)return;
    const buf=compose();
    while(frames<24*(Date.now()-start)/1000){
      frames++;
      if(!ff.stdin.write(buf))break;
    }
  },15);
  const still=name=>fs.writeFileSync(path.join(out,name+".png"),nativeImage.createFromBitmap(compose(),{width:w,height:h}).toPNG());
  try{
    if (cling) {
      // 只在录制窗口快进空闲计时，固定两次抽签，让每次演示都能看到求抱和回吻。
      await js(`__qaVisits.route(608);
        Math.random=()=>.5;
        const time=performance.now.bind(performance), dt=__petDebug().visit.due-time()+30;
        performance.now=()=>time()+dt; true`);
      await until("__petDebug().visit.phase==='asking' && __petDebug().gesture==='askHug'");
      await sleep(2530);
      still("cling");
      await js("Math.random=()=>.05;document.getElementById('fulfill').click()");
      await until("__petDebug().gesture==='blowKiss'");
      await until("__petDebug().visit.phase===null");
      await sleep(720);
      await js("__petDebug.setIdleMs(180000)");
      await until("__petDebug().gesture==='rubEyes'");
      await sleep(4950);
      return;
    }
    await js("__qaVisits.route(608);__qaEmitTray('ask-pat')");
    await until("__petDebug().visit.phase==='asking'");
    await sleep(1600);
    still("affection");
    await sleep(510);
    await js("document.getElementById('fulfill').click()");
    await sleep(1150);
    still("patted");
    await until("__petDebug().visit.phase===null");
    await sleep(730);
    await js("__qaVisits.mode('stay');__qaEmitTray('ask-fish')");
    await until("__petDebug().gesture==='askFish'");
    await sleep(1750);
    still("ask-fish");
    await sleep(380);
    await js("document.getElementById('fulfill').click()");
    await sleep(3280);
  } finally {
    clearInterval(timer);
    ff.stdin.end();
    const [code]=await finished;
    if(code||problem) throw problem||Error(code);
    pet.destroy();
  }
}
app.whenReady().then(record).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1)});
