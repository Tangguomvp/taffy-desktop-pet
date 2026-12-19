const {app,BrowserWindow} = require("electron");
const fs=require("node:fs"),path=require("node:path");
const out=path.join(__dirname,"qa","affection");
fs.mkdirSync(out,{recursive:true});
async function render() {
  const THREE = await import("three");
  const {loadModel} = await import("../renderer/model-loader.mjs");
  const {actionById,ACTIONS} = await import("../renderer/actions.mjs");
  const {BASE_PMX} = await import("../renderer/wardrobe.mjs");
  const {samplePlayPose} = await import("../renderer/play-stage.mjs");
  const {applyMotionPose,PREVIEW_PHASES} = await import("../renderer/pose.mjs");
  const {setLegRig}=await import("../renderer/motion.mjs");
  const mesh=await loadModel(BASE_PMX), bone=n=>mesh.skeleton.getBoneByName(n);
  setLegRig(bone("右ひざD").position.length(),bone("右足首D").position.length());
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(28, .78,.1,150);
  const lamp = new THREE.DirectionalLight(0xfff3e8,1.7);
  lamp.position.set(-6,18,14);
  scene.add(mesh,lamp,new THREE.AmbientLight(0xfff4ea,.95),new THREE.HemisphereLight(0xffe8d8,0x7a5360,1.25));
  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
  renderer.setSize(280,360);
  renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  const show=(id,p,x,y,w,h)=>{
    const pose=samplePlayPose(mesh,id,p,2+p);
    applyMotionPose(mesh,pose);
    if(!mesh.skeleton.boneMatrices.every(Number.isFinite))throw Error(id+" "+p);
    renderer.render(scene,camera);
    ctx.drawImage(renderer.domElement,x,y,w,h);
  };
  const pages = [];
  for(const a of ACTIONS) {
    for(let i=0;i<=20;i++) {
      applyMotionPose(mesh,samplePlayPose(mesh,a.id,i/20,i/20));
      if(!mesh.skeleton.boneMatrices.every(Number.isFinite))throw Error(a.id+" "+i);
    }
  }
  camera.position.set(0,9.1,41);
  camera.lookAt(0,9.1,0);
  canvas.width=1200;canvas.height=288*Math.ceil(ACTIONS.length/6);
  for(let i=0;i<ACTIONS.length;i++){
    const a=ACTIONS[i],x=i%6*200,y=Math.floor(i/6)*288;
    ctx.fillStyle=(Math.floor(i/6)+i)%2?"#fff7ef":"#fff0f1";
    ctx.fillRect(x,y,200,288);
    show(a.id,PREVIEW_PHASES[a.id]??.5,x,y,200,254);
    ctx.fillStyle="#6d3445";ctx.font="bold 16px Microsoft YaHei";ctx.textAlign="center";
    ctx.fillText(a.name,x+100,y+272);
  }
  pages.push(canvas.toDataURL().split(",")[1]);
  camera.position.set(0,11.7,25);camera.lookAt(0,11.7,0);
  const samples={sneeze:[.36,.50,.57],peekaboo:[.32,.47,.72],kittenPaws:[.24,.34,.48],highFive:[.29,.47,.65],askPat:[.26,.49,.68],askFish:[.24,.44,.67],careJoy:[.26,.44,.6],doubleHeart:[.3,.5,.65],singleHeart:[.3,.5,.65]};
  for (const group of [Object.keys(samples).slice(0,4),Object.keys(samples).slice(4)]) {
    canvas.width=840;canvas.height=group.length*330;
    group.forEach((id,i)=>{
      ctx.fillStyle=i%2?"#fff7ef":"#fff0f1";ctx.fillRect(0,330*i,840,330);
      ctx.fillStyle="#6d3445";ctx.font="bold 16px Microsoft YaHei";
      ctx.fillText(actionById(id).name,8,330*i+24);
      samples[id].forEach((p,j)=>show(id,p,j*280,330*i+6,275,340));
    });
    pages.push(canvas.toDataURL().split(",")[1]);
  }
  renderer.dispose();
  return pages;
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,webSecurity:false}});
  await win.loadFile(path.join(__dirname,"wardrobe-reel.html"));
  const pages=await win.webContents.executeJavaScript("("+render.toString()+")()");
  pages.forEach((data,i)=>fs.writeFileSync(path.join(out,["actions","gestures","reactions"][i]+".png"),Buffer.from(data,"base64")));
  win.destroy();
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
