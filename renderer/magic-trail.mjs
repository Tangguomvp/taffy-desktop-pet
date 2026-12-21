// 一笔画按弧长采样，和屏幕上的图案使用同一组轮廓。与绘制速度、起笔位置和方向无关。
const count = 60;
const turn = Math.PI * 2;
const ring = (n, step = 1, inset = 1) => Array.from({ length:n }, (_, i) => {
  const angle = turn * i * step / n;
  const r = i % 2 ? inset : 1;
  return { x:r * Math.sin(angle), y:-r * Math.cos(angle) };
});
const heart = Array.from({length:96}, (_,i) => {
  const t = turn * i / 96;
  return { x:16 * Math.sin(t) ** 3, y:-13 * Math.cos(t) + 5 * Math.cos(2*t) + 2 * Math.cos(3*t) + Math.cos(4*t) };
});
const shapes = { heart, circle:ring(count), star:ring(5,2) };
const labels = { heart:"比心", circle:"转圈", star:"雀跃" };
const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

function bounds(points) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const {x,y} of points) {
    left = Math.min(left,x);
    top = Math.min(top,y);
    right = Math.max(right,x);
    bottom = Math.max(bottom,y);
  }
  return { left, top, w:right-left, h:bottom-top };
}

function resample(points, {left,top,w,h} = bounds(points)) {
  const path = points.map(p => ({x:(p.x-left)/w-.5, y:(p.y-top)/h-.5}));
  path.push(path[0]);
  const marks = [0];
  for (let i=1; i<path.length; i++) marks.push(marks[i-1]+distance(path[i-1],path[i]));
  const result = [];
  for (let i=0,j=1; i<count; i++) {
    const target = i * marks.at(-1)/count;
    while (marks[j] < target) j++;
    const p = path[j-1], q = path[j];
    const t = (target-marks[j-1]) / (marks[j]-marks[j-1] || 1);
    result.push({x:p.x+(q.x-p.x)*t, y:p.y+(q.y-p.y)*t});
  }
  return result;
}

// 点积和叉积给出最佳旋转角的余弦与正弦分量，歪一点的爱心和倒着画的星星也能认。
function error(drawn, pattern) {
  let best = Infinity;
  for (const direction of [-1,1]) {
    for (let i=0; i<count; i++) {
      let sum=0, dot=0, cross=0;
      for (let j=0; j<count; j++) {
        const p = drawn[j], q = pattern[(count+i+direction*j)%count];
        dot += p.x*q.x + p.y*q.y;
        cross += p.x*q.y - p.y*q.x;
        sum += p.x*p.x+p.y*p.y+q.x*q.x+q.y*q.y;
      }
      best = Math.min(best, sum - 2*Math.hypot(dot,cross));
    }
  }
  return Math.sqrt(Math.max(0,best)/count);
}

const patterns = Object.entries({...shapes, outline:ring(10,1,.43)}).map(([name,points]) =>
  [name==="outline" ? "star" : name, resample(points)]);

export function recognizeTrail(points, level = "normal") {
  if (!Array.isArray(points) || points.length<6 || points.some(p=>!Number.isFinite(p?.x)||!Number.isFinite(p?.y))) return null;
  const box = bounds(points);
  const span = Math.max(box.w,box.h);
  const tolerance = level === "soft" ? 1.28 : level === "strict" ? .76 : 1;
  if (span<32 || Math.min(box.w,box.h)<span*.42 || distance(points[0],points.at(-1)) > span*.31*tolerance) return null;
  const path = resample(points,box);
  let area=0, length=0;
  for (let i=0; i<count; i++) {
    const p=path[i], q=path[(i+1)%count];
    area += p.x*q.y-p.y*q.x;
    length += distance(p,q);
  }
  const roundness = turn * Math.abs(area)/(length*length);
  let match = null, best = Infinity;
  for (const [name,pattern] of patterns) {
    if (name==="circle" && roundness < .85-.13*(tolerance-1)) continue;
    if (name==="star" && roundness>.62) continue;
    const score = error(path,pattern);
    if (score<best && score<tolerance*({heart:.096, circle:.084, star:.128})[name]) {
      match = name;
      best = score;
    }
  }
  return match;
}

function waveTracker() {
  let since, last, anchor, edge, minY, maxY, direction, turns, cooldown = 0;
  const reset = () => { last = null; };
  function wave(x,y,now,width,height,sensitivity) {
    if (!(x>=0 && x<=width && y>=0 && y<=height && width>0 && height>0) ||
        !Number.isFinite(now) || now < cooldown) {
      reset();
      return false;
    }
    const span = Math.max(23, width * (sensitivity==="soft" ? .31 : sensitivity==="eager" ? .14 : .21));
    if (last == null || now<last || now-last>410 || now-since>1550 ||
        Math.max(maxY,y)-Math.min(minY,y) > Math.max(25,span*.67)) {
      anchor = edge = x;
      minY = maxY = y;
      turns = direction = 0;
      since = now;
    }
    last = now;
    minY = Math.min(minY,y);
    maxY = Math.max(maxY,y);
    if (!direction && Math.abs(x-anchor)>=span) direction = Math.sign(x-anchor);
    if (direction*(x-edge)>0) edge = x;
    if (direction*(edge-x)<span) return false;
    direction = -direction;
    edge = x;
    if (++turns<2 || now-since<160) return false;
    cooldown = now + 8000;
    reset();
    return true;
  }
  return { wave, reset };
}

function symbol(name,size=100) {
  const points=shapes[name];
  const {left,top,w,h}=bounds(points);
  const scale=size/Math.max(w,h);
  return points.map(({x,y},i)=>(i?"L":"M")+((x-left-w/2)*scale+50).toFixed(1)+" "+
    ((y-top-h/2)*scale+50).toFixed(1)).join("")+"Z";
}

const duration = 30000;
const initialText = "按住左键，一笔画完";
export function createMagicTrail({ onExit, onMatch }={}) {
  const tracker = waveTracker();
  let overlay = null, timer;
  function cancel() {
    if (!overlay) return;
    clearTimeout(timer);
    window.removeEventListener("keydown",key);
    document.removeEventListener("visibilitychange",hide);
    overlay.remove();
    overlay = null;
    tracker.reset();
    onExit?.();
  }
  function hide() {
    if (document.hidden) cancel();
  }
  function key(event) {
    if (event.key==="Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  }
  function start(level="normal") {
    if (overlay) return false;
    tracker.reset();
    const root = overlay = document.createElement("div");
    root.id = "magicTrail";
    root.setAttribute("role","dialog");
    root.setAttribute("aria-label","和小菲画一画");
    root.innerHTML = `
      <div class="magic-pad">
        <svg class="magic-guide" viewBox="-5 -5 110 110" aria-hidden="true">
          <path/><path/>
        </svg>
        <svg class="magic-ink" aria-hidden="true"><path/><path/><circle r="5"/></svg>
      </div>
      <div class="magic-card">
        <div class="magic-top">
          <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" />
            <circle class="magic-time" cx="14" cy="14" r="11" pathLength="1" />
            <path d="M14 6Q14 14 21 14Q14 14 14 22Q14 14 7 14Q14 14 14 6" />
          </svg>
          <span role="status">${initialText}</span>
          <button class="magic-close" type="button" aria-label="结束画画" title="退出画画（Esc）">×</button>
        </div>
        <div class="magic-choices">
          ${Object.entries(labels).map(([name,label])=>`<button type="button" data-shape="${name}">
            <svg viewBox="-7 -7 114 114" aria-hidden="true"><path d="${symbol(name)}"/></svg>${label}
          </button>`).join("")}
        </div>
      </div>`;
    document.body.append(root);
    root.querySelector(".magic-time").animate([{strokeDashoffset:0},{strokeDashoffset:1}],{duration,fill:"forwards"});
    timer = setTimeout(cancel,duration);
    window.addEventListener("keydown",key);
    document.addEventListener("visibilitychange",hide);
    const pad = root.querySelector(".magic-pad");
    const status = root.querySelector('[role="status"]');
    const ink = pad.querySelector(".magic-ink");
    const nib = ink.querySelector("circle");
    const lines = ink.querySelectorAll("path");
    let pointer = null, points, d;
    const clear = () => {
      pointer = null;
      points = [];
      d = "";
      root.classList.remove("is-drawing");
    };
    const guide = name => {
      clear();
      status.textContent = initialText;
      for (const btn of root.querySelectorAll("[data-shape]")) btn.setAttribute("aria-pressed",btn.dataset.shape===name);
      for (const line of pad.querySelectorAll(".magic-guide path")) line.setAttribute("d",symbol(name,95));
    };
    for (const btn of root.querySelectorAll("[data-shape]")) btn.onclick = () => guide(btn.dataset.shape);
    guide("heart");
    root.querySelector(".magic-close").onclick = cancel;
    for (const event of ["pointerdown","pointermove","pointerup","pointercancel"]) {
      root.addEventListener(event, e => e.stopPropagation());
    }
    root.oncontextmenu = e => {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    const draw = e => {
      const p = { x:e.clientX, y:e.clientY };
      if (points.length && distance(p,points.at(-1))<1.6) return;
      if (points.length>=1800) {
        clear();
        status.textContent = "一笔就好，再试试吧";
        return;
      }
      d += (points.length ? "L":"M")+p.x.toFixed(1)+" "+p.y.toFixed(1);
      points.push(p);
      for (const line of lines) line.setAttribute("d",d);
      nib.setAttribute("cx",p.x);
      nib.setAttribute("cy",p.y);
    };
    pad.onpointerdown = e => {
      if (pointer!=null || e.button!==0) return;
      e.preventDefault();
      pointer=e.pointerId;
      if (e.isTrusted) {
        try { pad.setPointerCapture(e.pointerId); }
        catch { clear(); return; }
      }
      status.textContent = "画好松手，我来猜！";
      root.classList.add("is-drawing");
      draw(e);
    };
    pad.onpointermove = e => {
      if (pointer===e.pointerId) draw(e);
    };
    pad.onlostpointercapture = pad.onpointercancel = e => {
      if (pointer!==e.pointerId) return;
      clear();
      status.textContent = initialText;
    };
    pad.onpointerup = e => {
      if (pointer!==e.pointerId || e.button!==0) return;
      draw(e);
      const match=recognizeTrail(points,level);
      clear();
      if (!match) {
        status.textContent = "沿虚线再画一次吧";
        return;
      }
      cancel();
      onMatch?.(match);
    };
    return true;
  }
  return {
    get active() { return !!overlay; },
    start, cancel,
    wave(...args) { return !overlay && tracker.wave(...args); },
    resetWave: tracker.reset,
  };
}
