// 同一姿态在两台相机下看肩肘、腕和指尖，无需改动原始模型或用户存档。
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"), path = require("node:path");
const out = path.join(__dirname, "qa", "joints");
fs.mkdirSync(out,{recursive:true});
const ref = process.argv.includes("--compare");
async function sample(compare) {
  const THREE = await import("three");
  const { loadModel } = await import("../renderer/model-loader.mjs");
  const { BASE_PMX } = await import("../renderer/wardrobe.mjs");
  const source = async prefix=>({
    ...(await import(prefix+"actions.mjs")),
    ...(await import(prefix+"pose.mjs")),
    ...(await import(prefix+"preview-pose.mjs")),
    ...(await import(prefix+"motion.mjs")),
  });
  const current = await source("../renderer/");
  const original = compare ? await source("../_backup_joint/original/renderer/") : current;
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xfff3e8,1.7);
  key.position.set(-6,18,14);
  const rim = new THREE.DirectionalLight(0xffb7c8,.45);
  rim.position.set(8,10,-8);
  scene.add(key,rim,new THREE.AmbientLight(0xfff4ea,.95),new THREE.HemisphereLight(0xffe8d8,0x7a5360,1.25));
  const rig = async driver=>{
    const mesh=await loadModel(BASE_PMX);
    const bone=n=>mesh.skeleton.getBoneByName(n);
    driver.setLegRig(bone("右ひざD").position.length(),bone("右足首D").position.length());
    return {mesh,driver};
  };
  const a=await rig(original), b=await rig(current);
  const render=new THREE.WebGLRenderer({antialias:true,alpha:true});
  render.outputColorSpace=THREE.LinearSRGBColorSpace;
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  const W=308,H=266;
  render.setSize(W*2,H*2);
  const camera=new THREE.PerspectiveCamera(26,W/H,.05,110);
  function draw({mesh,driver},id,p,angle,x,y,macro) {
    const spec=driver.actionById(id==="jog"?"walk":id);
    const span=driver.previewElapsed(spec,1);
    const t=p*span;
    const pose=driver.samplePreviewPose(mesh,spec,t,t,span);
    if(id==="jog"){pose.walk=driver.sampleWalkMotion(t,1,true);pose.facing=driver.facingYawForDirection(1,1,true);}
    driver.applyMotionPose(mesh,pose);
    scene.add(mesh);mesh.updateMatrixWorld(true);
    const point=new THREE.Vector3(0,9.55,.1);
    if(macro) mesh.skeleton.getBoneByName(macro+"中指１").getWorldPosition(point);
    const d=macro?6.9:23.3;
    camera.position.set(point.x+d*Math.sin(angle),point.y+.24,point.z+d*Math.cos(angle));
    camera.lookAt(point);
    render.render(scene,camera);
    scene.remove(mesh);
    ctx.drawImage(render.domElement,x,y,W,H);
  }
  const result = {};
  function page(name,rows,macro=false) {
    const cols=compare?4:3;
    canvas.width=W*cols;canvas.height=H*rows.length+56;
    ctx.fillStyle="#fff7f1";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.textAlign="center";ctx.fillStyle="#783b54";ctx.font="bold 18px Microsoft YaHei UI";
    const heads=compare?["原动作 · 正面","调整后 · 正面","原动作 · 侧面","调整后 · 侧面"]:["正面","斜侧","侧面"];
    heads.forEach((t,i)=>ctx.fillText(t,W*(i+.5),34));
    rows.forEach(([id,p,side="右",dir=side==="右"?-1:1],i)=>{
      const y=56+i*H;
      for(let j=0;j<cols;j++){
        ctx.fillStyle=(j%2===0&&compare)?"#f1edef":i%2===0?"#ffebec":"#fff3e4";
        ctx.fillRect(W*j,y,W,H-2);
        draw(compare&&j%2===0?a:b,id,p,(compare?(j<2?0:1.14):j*.64)*dir,W*j,y,macro?side:null);
      }
      ctx.font="bold 14px Microsoft YaHei UI";ctx.fillStyle="#854162";ctx.textAlign="left";
      ctx.fillText(current.actionById(id==="jog"?"walk":id).name,9,y+20);
    });
    result[name]=canvas.toDataURL().split(",")[1];
  }
  page("upper",[["idle",0],["wave",.51],["peace",.42],["tilt",.51],["highFive",.47,"左"]]);
  page("care",[["askPat",.49],["askFish",.44],["careJoy",.44],["doubleHeart",.49],["kittenPaws",.42]]);
  page("moving",[["wave",.115],["pinkyPromise",.15,"左"],["peekaboo",.15],["puzzled",.5],["jog",.31]]);
  page("arms",[["dance",.5],["groove",.49],["offer",.55],["peekaboo",.32],["pinkyPromise",.40,"左"]]);
  page("hand",[["idle",0],["wave",.51],["cheer",.43],["kittenPaws",.24],["askFish",.44]],true);
  page("hand2",[["askPat",.49],["careJoy",.44],["pinkyPromise",.48,"左"],["peace",.54],["singleHeart",.45]],true);
  render.dispose();
  return result;
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,webSecurity:false}});
  await win.loadFile(path.join(__dirname,"wardrobe-reel.html"));
  const pages=await win.webContents.executeJavaScript("("+sample.toString()+")("+ref+")");
  for(const [name,data] of Object.entries(pages)) fs.writeFileSync(path.join(out,(ref?"compare-":"")+name+".png"),Buffer.from(data,"base64"));
  win.destroy();
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
