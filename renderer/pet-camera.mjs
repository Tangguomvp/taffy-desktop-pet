import { Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, WebGLRenderTarget } from "three";

const W = 1080, H = 1350;
const rw = 1280, rh = 1600;

// 读取的是 WebGL 从左下角开始的预乘像素。还原直通 alpha，保留抗锯齿的半透明边缘。
export function preparePortrait(pixels, width, height) {
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const alpha = pixels[i + 3];
      if (!alpha) continue;
      if (alpha !== 255) {
        for (let j = i; j < i + 3; j++) pixels[j] = Math.min(255, Math.round(pixels[j] * 255 / alpha));
      }
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) throw new Error("还没看到小菲");
  return { left, top, width:right-left+1, height:bottom-top+1,
    clipped: left === 0 || top === 0 || right === width-1 || bottom === height-1 };
}

// 从当前骨骼重绘，只包含模型与场景里的道具。独立镜头避开桌宠画面为气泡预留的顶部空间。
function expose(renderer, scene, lens, target, pixels) {
  const original = renderer.getRenderTarget();
  const color = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  const changes = new Map();
  try {
    // MMD 材质默认会平方 alpha。只在此次绘制中改为正常的覆盖率累积，避免透明 PNG 有黑边。
    scene.traverseVisible(object => {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const m of materials) {
        if (m?.blending !== CustomBlending || changes.has(m)) continue;
        changes.set(m, [m.blendSrcAlpha, m.blendDstAlpha]);
        m.blendSrcAlpha = OneFactor;
        m.blendDstAlpha = OneMinusSrcAlphaFactor;
      }
    });
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    // 使用与桌宠抠像着色器一致的线性颜色，不把绿色背景混入衣料。
    renderer.clear();
    renderer.render(scene, lens);
    // Three r170 的异步回读要等 GPU 完成才释放 PIXEL_PACK_BUFFER。
    // 在退出当前帧前就还原绑定，让桌宠的鼠标命中检测可以继续同步读蒙版。
    const gl = renderer.getContext();
    const binding = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
    try {
      return renderer.readRenderTargetPixelsAsync(target, 0, 0, rw, rh, pixels);
    } finally {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, binding);
    }
  } finally {
    for (const [m, factors] of changes) [m.blendSrcAlpha, m.blendDstAlpha] = factors;
    renderer.setRenderTarget(original);
    renderer.setClearColor(color, alpha);
  }
}

async function snapshot(renderer, scene, camera) {
  const lens = camera.clone();
  const pixels = new Uint8Array(rw * rh * 4);
  const target = new WebGLRenderTarget(rw, rh, { samples: 4 });
  try {
    for (const zoom of [1.12, .82, .56]) {
      lens.setViewOffset(rw*zoom, rh*zoom, rw*(zoom-1)/2, rh*(.64*zoom-.5), rw, rh);
      await expose(renderer, scene, lens, target, pixels);
      const box = preparePortrait(pixels, rw, rh);
      if (!box.clipped) return { pixels, box };
    }
    throw new Error("还没能拍到全身");
  } finally {
    target.dispose();
  }
}

function shape(c, d, color) {
  c.fillStyle = color;
  c.fill(new Path2D(d));
}
function oval(c, x, y, rx, ry, color, angle = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, angle, 0, 2*Math.PI);
  c.fill();
}
function place(c, x, y, r, a, draw) {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.scale(r, r);
  draw();
  c.restore();
}
function glow(c, x, y, r, tint) {
  const g = c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,tint);
  g.addColorStop(1,tint.slice(0,7)+"00");
  oval(c,x,y,r,r,g);
}
function sparkle(c,x,y,r,fill) {
  place(c,x,y,r,0,()=>shape(c,"M0 -1 Q.1 -.11 .77 0 Q.1 .11 0 1 Q-.1 .11 -.77 0 Q-.1 -.11 0 -1",fill));
}
function sky(c, colors) {
  const gradient = c.createLinearGradient(0,50,0,1110);
  colors.forEach((color,i)=>gradient.addColorStop(i/(colors.length-1),color));
  c.fillStyle = gradient;
  c.fillRect(0,0,W,H);
}
function blossom(c, x, y, r, angle, light) {
  place(c, x, y, r, angle, () => {
    const petals = c.createLinearGradient(0,0,0,-1);
    petals.addColorStop(0, light ? "#ffafbb" : "#ee7894");
    petals.addColorStop(1, light ? "#fffdf8" : "#ffb9cb");
    for (let i = 0; i < 5; i++) {
      shape(c,"M0 0 C-.27 -.19 -.57 -.84 -.1 -1 L0 -.87 L.1 -1 C.57 -.84 .27 -.19 0 0",petals);
      oval(c,0,-.18,.023,.16,"#dd637f");
      oval(c,0,-.32,.045,.045,"#fff4a9");
      c.rotate(Math.PI*2/5);
    }
  });
}
function spring(c) {
  sky(c, ["#ffb2bf","#ffdfd1","#fff6da","#ffddcd"]);
  glow(c,260,388,450,"#fff8dcf0");
  for (let i=0; i<28; i++) {
    const r = 13 + i*29 % 76;
    oval(c, (i*53)%W, (i*173)%1060, r, r, "#fffeea48");
  }
  shape(c,"M0 880 Q200 720 520 918 Q840 690 1080 820 V1130 H0Z","#ffccbd");
  shape(c,"M0 955 Q240 784 580 972 Q850 820 1080 938 V1130 H0Z","#ffe4cb");
  shape(c,"M0 1080 Q360 899 1080 1015 V1130 H0Z","#fff0d2");
  for (const side of [0,1]) {
    c.save();
    if (side) { c.translate(W,0); c.scale(-1,1); c.translate(-62,48); }
    shape(c,"M0 48 Q200 60 350 193 Q221 102 121 135 Q174 107 208 111 Q106 74 0 91Z","#bc7367");
    shape(c,"M22 54 Q140 94 168 296 Q111 92 20 105Z","#bc7367");
    for (const [x,y,r] of [[25,107,70],[145,65,75],[91,195,44],[183,144,38],[294,128,48],
      [119,240,46],[189,290,29],[226,86,46],[329,169,28],[72,158,61],[153,184,45],[70,305,32]]) {
      blossom(c,x,y,r,(x+y)*.1,x%2===1);
    }
    for(let i=0;i<18;i++) {
      const x = 42+i*23;
      const y = 969 + Math.sin(i*.63)*28 + i*8;
      oval(c,x+16,y+16,12,35,"#f3a49d",.68);
      blossom(c,x,y,17+i*17%27,i*.33,i%3!==1);
    }
    c.restore();
  }
  for (const [x,y,a] of [[405,168,1],[237,356,2.3],[104,482,2.8],[850,277,.6],
    [923,539,2.5],[824,762,-.8],[214,775,.8],[169,589,1],[876,950,-1],[354,951,2.7]]) {
    place(c,x,y,19,a,()=>shape(c,"M0 1 C-.51 .63 -.79 -.54 -.15 -1 L0 -.78 L.18 -1 C.81 -.57 .38 .66 0 1","#ed809abf"));
  }
  for(const [x,y,s] of [[121,406,26],[900,361,19],[909,804,26],[192,834,19],[251,558,12]]) {
    sparkle(c,x,y,s,"#fff");
    sparkle(c,x+30,y-27,s*.5,"#fdb764");
  }
}

function midnight(c) {
  sky(c, ["#363d87","#6666ba","#bc96d8","#f7bcc7"]);
  glow(c,570,565,500,"#fce6ffd0");
  glow(c,872,237,236,"#ffd79594");
  shape(c,"M911 134 A103 103 0 1 0 955 307 A111 111 0 0 1 911 134","#ffedb3");
  for (let i=1;i<=92;i++) {
    const r = 1 + i%7*.46;
    oval(c,(i*173)%W,(i*i*49+i*71)%855,r,r,"#fff8ecb8");
  }
  for(const [x,y,r] of [[213,237,21],[119,468,12],[741,205,18],[912,508,23],
    [841,633,12],[245,761,24],[279,174,10],[159,552,29],[876,678,19],[775,113,10]]) {
    glow(c,x,y,r*2,"#ffcd80b0");
    sparkle(c,x,y,r,"#fff7ca");
  }
  for (const [x,y,r] of [[101,238,1],[798,482,.7],[128,727,.6]]) {
    place(c,x,y,r,-.57,()=>shape(c,"M0 -3 L319 0 L0 3Z","#fff7e1ac"));
    sparkle(c,x,y,r*21,"#fffde5");
  }
  for (let i=0;i<3;i++) {
    const tint = ["#cfaddf","#e5c6ee","#f6e0f1"][i];
    const y = 860+i*96;
    for(let j=0;j<12;j++) {
      const x = j*100;
      const h = y+148*Math.sin(x/344)+Math.sin(j*12.7+i*8)*45;
      oval(c,x,h,80+j%4*13,86,tint);
      c.fillStyle = tint;
      c.fillRect(x-80,h,160,H-h);
    }
  }
  shape(c,"M0 1021 Q540 929 1080 1021 V1150 H0Z","#fff0e7");
}

function caption(c, night, date) {
  const ink = night ? "#544982" : "#9b4661";
  const tint = night ? "#7660b0" : "#d46380";
  c.fillStyle = ink;
  c.font = "bold 65px KaiTi, 'Microsoft YaHei'";
  c.letterSpacing = "7px";
  c.fillText(night ? "星夜好梦" : "樱花树下", 63, 1235);
  c.fillStyle = tint;
  c.font = "bold 21px Georgia";
  c.letterSpacing = "5px";
  c.fillText(night ? "TAFFY   /   STARRY NIGHT" : "TAFFY   /   SAKURA", 69, 1284);
  const pad = n=>String(n).padStart(2,"0");
  const label = [date.getFullYear(),pad(date.getMonth()+1),pad(date.getDate())].join(".");
  c.font = "bold 33px 'Segoe Print', cursive";
  c.textAlign = "right";
  c.letterSpacing = "1px";
  c.fillText(label, 826, 1242);
  place(c,942,1226,1,.24,()=>{
    c.strokeStyle=tint;
    c.lineWidth=3;
    for (const r of [65,76]) {
      c.beginPath(); c.arc(0,0,r,0,Math.PI*2); c.stroke(); c.setLineDash([5,4]);
    }
    for (const [x,y,a] of [[-34,-9,-.52],[-13,-28,-.28],[13,-28,.28],[34,-9,.52]]) {
      oval(c,x,y,9,14,tint,a);
    }
    shape(c,"M-29 23 Q-28 15 -12 0 Q0 -10 12 0 Q31 17 30 25 Q29 40 12 36 Q0 32 -12 36 Q-29 40 -29 23",tint);
    sparkle(c,0,18,11,"#fffaf1");
  });
}

export async function capturePet(renderer, scene, camera, options = {}) {
  const {pixels, box} = await snapshot(renderer, scene, camera);
  const source = new OffscreenCanvas(rw, rh);
  const rgba = new Uint8ClampedArray(pixels.buffer);
  source.getContext("2d").putImageData(new ImageData(rgba, rw, rh), 0, 0);

  const frame = new OffscreenCanvas(W, H);
  const c = frame.getContext("2d");
  const clear = options.photoStyle === "clear";
  const night = options.photoStyle === "night";
  const scale = Math.min((clear ? 1000 : 904) / box.width, (clear ? 1270 : 942) / box.height);
  const w = box.width * scale, h = box.height * scale;
  const bottom = clear ? (H+h)/2 : 1053;

  if (!clear) {
    c.fillStyle = "#fffaf1";
    c.fillRect(0, 0, W, H);
    c.save();
    c.beginPath();
    c.roundRect(50, 50, 980, 1060, 13);
    c.clip();
    if (night) midnight(c);
    else spring(c);
    place(c, W/2, bottom, 1, 0, () => {
      c.scale(1,.12);
      glow(c,0,0,w*.43,night ? "#70539977" : "#ad50584d");
    });
    c.restore();
    caption(c, night, new Date());
  }

  c.translate((W-w)/2,bottom);
  c.scale(1,-1);
  c.imageSmoothingQuality = "high";
  c.drawImage(source,box.left,box.top,box.width,box.height,0,0,w,h);
  const png = await frame.convertToBlob({type:"image/png"});
  return new Uint8Array(await png.arrayBuffer());
}
