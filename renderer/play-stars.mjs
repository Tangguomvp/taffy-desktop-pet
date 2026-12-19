// 所有判定均用 420 × 400 的逻辑坐标，窗口缩放和刷新率不会改变得分。
const WIDTH = 420, HEIGHT = 400, RIM = 338, HALF = 43;
const STREAK = 5;
const RULES = {
  easy: { limit: 30, goal: 20 },
  normal: { limit: 25, goal: 22 },
  hard: { limit: 22, goal: 34 },
};
const rulesFor = difficulty => Object.hasOwn(RULES, difficulty) ? RULES[difficulty] : RULES.normal;

export function starsGoal(difficulty) {
  const { limit, goal } = rulesFor(difficulty);
  return `${limit} 秒 · 目标 ${goal} 分`;
}

const TAU = Math.PI * 2;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

// 每组六颗落遍六条轨道。六颗爱心分散在不同轨道，停着不动无法通关。
export function createStarGame(random = Math.random, difficulty = "normal") {
  const { limit, goal } = rulesFor(difficulty);
  // 共用 39 次落点和 65 分满分，只缩放时间，避免换档后最高分失去可比性。
  const duration = RULES.normal.limit;
  const scale = limit / duration;
  const drops = [];
  const heartLanes = [0, 1, 2, 3, 4, 5];
  let lanes = [], prev = 2, heartLane;
  for (let t = 2.1; t < duration - .15; t += .83 - .41 * t / duration) {
    if (!lanes.length) {
      lanes = [0, 1, 2, 3, 4, 5];
      [heartLane] = heartLanes.splice(Math.floor(random() * heartLanes.length), 1);
    }
    const nearby = lanes.filter(i => i !== prev && Math.abs(i - prev) <= 4);
    const choices = nearby.length ? nearby : lanes;
    const lane = choices[Math.floor(random() * choices.length)];
    lanes.splice(lanes.indexOf(lane), 1);
    prev = lane;
    const life = 2 - .74 * t / duration;
    drops.push({
      x: 45 + 66 * lane + (random() - .5) * 18, start: (t - life) * scale, land: t * scale,
      drift: (random() - .5) * 42, spin: random() * TAU,
      points: lane === heartLane ? 3 : 1,
    });
  }
  return {
    limit, goal, drops, phase: "ready", time: 0, next: 0, x: WIDTH / 2, score: 0,
    catches: 0, streak: 0, best: 0, misses: 0,
  };
}

// 每次推进到下一颗经过篮沿的准确时刻再做判定，低帧率时也不会穿过篮子。
export function stepStars(game, seconds, input = {}) {
  const events = [];
  if (game.phase !== "playing" || !(seconds > 0)) return events;
  const end = Math.min(game.time + seconds, game.limit);
  const moveTo = time => {
    const dt = time - game.time;
    const dx = input.target == null ? (input.direction || 0) * 800 * dt
      : clamp(input.target - game.x, -1000 * dt, 1000 * dt);
    game.x = clamp(game.x + dx, HALF, WIDTH - HALF);
    game.time = time;
  };
  while (game.next < game.drops.length && game.drops[game.next].land <= end) {
    const drop = game.drops[game.next++];
    moveTo(drop.land);
    if (Math.abs(game.x - drop.x) <= HALF + 4) {
      game.streak++;
      game.best = Math.max(game.best, game.streak);
      game.catches++;
      game.misses = 0;
      const bonus = game.streak % STREAK === 0 ? 2 : 0;
      const gained = drop.points + bonus;
      const reached = game.score < game.goal && game.score + gained >= game.goal;
      game.score += gained;
      events.push({ type: "catch", drop, gained, bonus, reached });
    } else {
      game.streak = 0;
      game.misses++;
      events.push({ type: "miss", drop });
    }
  }
  moveTo(end);
  if (end === game.limit) {
    game.phase = "done";
    const won = game.score >= game.goal;
    const summary = "接住 " + game.catches + " 颗，" +
      (won ? "最高 " + game.best + " 连击" : "还差 " + (game.goal - game.score) + " 分过关");
    events.push({ type: "finish", result: { score: game.score, won, summary } });
  }
  return events;
}

function oval(c, x, y, rx, ry, color, tilt = 0) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, tilt, 0, TAU);
  c.fillStyle = color;
  c.fill();
}

function glint(c, x, y, r, color) {
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x, y, x + r * .67, y);
  c.quadraticCurveTo(x, y, x, y + r);
  c.quadraticCurveTo(x, y, x - r * .67, y);
  c.quadraticCurveTo(x, y, x, y - r);
  c.fillStyle = color;
  c.fill();
}

function stroke(c, color, width) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.stroke();
}

function glow(c, x, y, radius, color) {
  const gradient = c.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "transparent");
  oval(c, x, y, radius, radius, gradient);
}

// 固定的手绘背景只在视口或像素比改变时重画。
function paintSky(c, width, height) {
  const sky = c.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#302759");
  sky.addColorStop(.42, "#544487");
  sky.addColorStop(.77, "#9072b4");
  sky.addColorStop(1, "#ffb9c1");
  c.fillStyle = sky;
  c.fillRect(0, 0, width, height);
  glow(c, width * .09, height * .7, width * .6, "#63bdfe46");
  glow(c, width * .88, height * .66, width * .49, "#ff9ac047");
  const scale = Math.min(width, height) / 400;
  for (let i = 0; i < 85; i++) {
    const r = (.4 + .7 * (i % 4) / 3) * scale;
    oval(c, width * ((i * .61803) % 1), height * ((Math.sin(i * 19.7) + 1) * .46), r, r, "#fff6e890");
  }

  c.save();
  c.translate(width * .12, height * .126);
  c.scale(scale, scale);
  glow(c, 0, 0, 56, "#ffdb7855");
  c.beginPath();
  c.moveTo(-5, -21);
  c.bezierCurveTo(-38, -11, -15, 39, 16, 14);
  c.bezierCurveTo(21, 9, 19, 8, 14, 9);
  c.bezierCurveTo(-5, 12, -14, -5, -4, -18);
  c.quadraticCurveTo(-1, -22, -5, -21);
  c.fillStyle = "#ffe4a2";
  c.fill();
  stroke(c, "#fff0bd", 1.4);
  glint(c, 10, -9, 7, "#fff9d4");
  c.restore();

  // 远处流星的尾迹。
  for (const [rx, ry, length] of [[.79, .18, 57], [.095, .62, 42], [.88, .54, 36]]) {
    const x = width * rx, y = height * ry;
    const tail = c.createLinearGradient(x, y, x + length, y - length * .8);
    tail.addColorStop(0, "#fff5cfab");
    tail.addColorStop(1, "#fff5cf00");
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + length, y - length * .8);
    stroke(c, tail, 1.6 * scale);
    glint(c, x, y, 5, "#fffbe3");
  }
  for (const [layer, color] of ["#ac9bdd", "#dcd3f8", "#f8e5f0"].entries()) {
    const base = height * (.89 + layer * .067);
    for (let i = 0; i < 16; i++) {
      const x = (i - 1) / 13;
      const y = base - Math.cos(x * TAU) * height * .047;
      const r = (27 + 16 * Math.cos(i * 2.35 + layer * 2.7)) * scale;
      const w = width * .078;
      oval(c, width * x, y, w, r, color);
      c.fillStyle = color;
      c.fillRect(width * x - w, y, w * 2, height * .3);
    }
  }
}

function star(c, x, y, size, angle, heart) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(size, size);
  glow(c, 0, 0, 1.85, heart ? "#ff82bdad" : "#ffdd70ac");
  c.beginPath();
  if (heart) {
    c.moveTo(0, -.57);
    c.bezierCurveTo(-.45, -1.28, -1.32, -.61, -.86, .05);
    c.quadraticCurveTo(-.59, .53, 0, .9);
    c.quadraticCurveTo(.59, .53, .86, .05);
    c.bezierCurveTo(1.32, -.61, .45, -1.28, 0, -.57);
  } else {
    // 每个尖都有小圆角。
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 - Math.PI / 2;
      const point = (offset, r) => [Math.cos(a + offset) * r, Math.sin(a + offset) * r];
      if (i === 0) c.moveTo(...point(-Math.PI / 5, .63));
      c.lineTo(...point(-.12, .96));
      c.quadraticCurveTo(...point(0, 1.14), ...point(.12, .96));
      c.lineTo(...point(Math.PI / 5, .63));
    }
  }
  c.closePath();
  const candy = c.createLinearGradient(0, -1, 0, 1);
  candy.addColorStop(0, heart ? "#ffc3da" : "#fff9a2");
  candy.addColorStop(1, heart ? "#ff6494" : "#ffb742");
  c.fillStyle = candy;
  c.fill();
  stroke(c, heart ? "#ffe2ed" : "#fff4bb", .09);
  for (const sign of [-1, 1]) {
    oval(c, .23 * sign, -.07, .071, .118, "#754361");
    oval(c, .37 * sign, .13, .13, .077, heart ? "#ee5e90" : "#ff946f");
  }
  c.beginPath();
  c.arc(0, .049, .117, .3, Math.PI - .3);
  stroke(c, "#754361", .06);
  oval(c, heart ? -.59 : -.13, heart ? -.5 : -.68, .107, .05, "#fffdea", -.84);
  c.restore();
}

function basket(c, x, y, scale, lean, bounce) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  oval(c, 0, 42, 39, 5, "#8160a540");
  c.rotate(lean);
  c.translate(0, 4 * bounce);
  c.scale(1 + .08 * bounce, 1 - .1 * bounce);
  const ink = "#913e64";
  for (const sign of [-1, 1]) {
    c.save();
    c.scale(sign, 1);
    c.beginPath();
    c.moveTo(16, 2);
    c.quadraticCurveTo(23, -9, 33, -18);
    c.quadraticCurveTo(38, -21, 39, -14);
    c.lineTo(41, 4);
    c.closePath();
    c.fillStyle = "#ff87a5";
    c.fill();
    stroke(c, ink, 2.8);
    c.beginPath();
    c.moveTo(24, 1);
    c.lineTo(34, -12);
    c.lineTo(36, 1);
    c.fillStyle = "#fff2df";
    c.fill();
    c.restore();
  }
  c.beginPath();
  c.moveTo(-40, 1);
  c.lineTo(-34, 29);
  c.quadraticCurveTo(-32, 38, -22, 38);
  c.lineTo(22, 38);
  c.quadraticCurveTo(32, 38, 34, 29);
  c.lineTo(40, 1);
  c.closePath();
  const fabric = c.createLinearGradient(0, 4, 0, 39);
  fabric.addColorStop(0, "#ffbad0");
  fabric.addColorStop(.78, "#ff90ab");
  fabric.addColorStop(.8, "#e9638d");
  c.fillStyle = fabric;
  c.fill();
  stroke(c, ink, 2.8);
  c.save();
  c.clip();
  c.beginPath();
  for (let i = -60; i < 55; i += 11) {
    c.moveTo(i, 0);
    c.lineTo(i + 29, 38);
    c.moveTo(i, 0);
    c.lineTo(i - 29, 38);
  }
  stroke(c, "#fff3da60", 1.8);
  c.restore();
  c.beginPath();
  c.roundRect(-43, -4, 86, 13, 6);
  c.fillStyle = "#ffe6ac";
  c.fill();
  stroke(c, ink, 2.7);
  oval(c, 0, .5, 38, 3.6, "#bb5e7d");
  // 针织爪印贴布。
  oval(c, 0, 19, 16, 14, "#fffae6");
  oval(c, 0, 23, 7, 5.5, ink);
  for (const [tx, ty] of [[-8, 17], [-3, 13], [3, 13], [8, 17]]) oval(c, tx, ty, 2.1, 2.9, ink, tx * .043);
  for (const sign of [-1, 1]) glint(c, sign * 24, 20, 6, "#fff9d3");
  c.restore();
}

function drawDrop(c, drop, t, sx, sy) {
  const u = (t - drop.start) / (drop.land - drop.start);
  const x = sx * (drop.x + drop.drift * Math.sin(Math.PI * u));
  const y = sy * (54 + (RIM - 54) * (.68 * u + .32 * u * u));
  const size = Math.min(sx, sy) * (drop.points === 3 ? 18 : 16);
  c.save();
  c.globalAlpha = clamp(u * 12, 0, 1);
  for (let i = 0; i < 5; i++) {
    const r = size * (.22 - i * .035);
    oval(c, x + Math.sin(drop.spin + i + t * 5) * 3, y - (1.2 + i * .48) * size,
      r, r, drop.points === 3 ? "#ffacd4af" : "#fff1ac95");
  }
  star(c, x, y, size, .26 * Math.sin(drop.spin + t * 4), drop.points === 3);
  c.restore();
}

function drawEffect(c, event, age, sx, sy) {
  const { drop, gained, bonus } = event;
  c.save();
  c.translate(drop.x * sx, RIM * sy);
  const scale = Math.min(sx, sy);
  c.scale(scale, scale);
  if (event.type === "miss") {
    c.globalAlpha = Math.max(0, 1 - age * 4);
    star(c, 0, age * 330, 16, age * 4, drop.points === 3);
  } else {
    c.globalAlpha = clamp(2 - age * 3, 0, 1);
    for (let i = 0; i < 9; i++) {
      const a = (i + .5) / 9 * Math.PI;
      const distance = (i % 2 === 0 ? 190 : 115) * age;
      glint(c, distance * Math.cos(a), -distance * Math.sin(a) + 128 * age * age,
        7 - age * 9, ["#fff8ab", "#fff4f1", "#ffabc2"][i % 3]);
    }
    c.font = 'bold 22px "Microsoft YaHei UI", sans-serif';
    c.textAlign = "center";
    c.lineJoin = "round";
    c.lineWidth = 4;
    c.strokeStyle = "#61355e";
    c.fillStyle = bonus ? "#fff59d" : "#fffbe7";
    const y = -21 - 57 * Math.sqrt(age);
    c.strokeText("+" + gained, 0, y);
    c.fillText("+" + gained, 0, y);
  }
  c.restore();
}

export function mountStars(root, { react, finish, onCatch, difficulty = "normal" }) {
  const game = createStarGame(Math.random, difficulty);
  const { limit, goal } = game;
  const view = document.createElement("div");
  view.className = "stars-game";
  view.tabIndex = -1;
  view.innerHTML = `
    <canvas aria-label="移动猫爪篮子，接住落下来的星星和爱心"></canvas>
    <div class="stars-hud" hidden>
      <div class="stars-score"><b>0</b> / ${goal}<span><i></i></span></div>
      <div class="stars-combo">0 连击</div>
      <div class="stars-clock"><b>${limit}</b> 秒</div>
      <button type="button" class="stars-pause" title="暂停（空格）" aria-label="暂停"></button>
    </div>
    <div class="stars-overlay">
      <h3>${limit} 秒攒够 <strong>${goal} 分</strong></h3>
      <div class="stars-legend">
        <span><svg viewBox="0 0 24 24" aria-label="星星"><path fill="#ffda6f" stroke="#fff7bc" d="M11 2Q12 0 13 2L16 8L22 9Q24 9 22 11L18 15L19 21Q19 23 17 22L12 19L6 22Q4 23 5 20L6 15L2 11Q0 9 2 9L8 8Z"/></svg>+1</span>
        <span><svg viewBox="0 0 24 24" aria-label="爱心"><path fill="#ff91b1" stroke="#ffdcdf" d="M12 6C5 -3 -9 9 12 22C33 9 19 -3 12 6Z"/></svg>+3</span>
        <span>每 ${STREAK} 连击 +2</span>
      </div>
      <button type="button" class="stars-start">开始游戏</button>
      <div class="stars-hint">移动鼠标、触屏拖动或按 ← → / A D</div>
    </div>`;
  root.append(view);
  const find = sel => view.querySelector(sel);
  const hud = find(".stars-hud"), overlay = find(".stars-overlay");
  const start = find(".stars-start"), pause = find(".stars-pause");
  const score = find(".stars-score b"), progress = find(".stars-score i");
  const clock = find(".stars-clock b"), combo = find(".stars-combo");
  const canvas = find("canvas"), c = canvas.getContext("2d");
  const sky = document.createElement("canvas");
  const lowMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const controls = new AbortController();
  const { signal } = controls;
  const keys = new Set();
  let width, height, dpr, sx, sy, frame, last;
  let pointer = null, effects = [], lean = 0, lastReact = 0;
  let lastCatch = -1;

  function draw(t) {
    c.drawImage(sky, 0, 0, width, height);
    const scale = Math.min(sx, sy);
    if (lowMotion) t = 0;
    for (let i = 1; i <= 19; i++) {
      glint(c, width * (i * .618 % 1), height * (i * .727 % .86),
        (3.5 + 2 * Math.sin(i * 9 + t * 2)) * scale, "#fff4bebb");
    }
    if (game.phase === "ready") {
      for (const [x, y, size, heart] of [[.114, .452, 28], [.868, .365, 22, true], [.74, .72, 16], [.296, .735, 13]]) {
        star(c, x * width, y * height + 4 * Math.sin(t * 2 + size),
          size * scale, .29 * Math.cos(size + t), heart);
      }
      basket(c, width / 2, height * .81, 1.23 * scale, .045 * Math.sin(t * 2), 0);
      return;
    }
    for (let i = game.next; i < game.drops.length && game.drops[i].start <= game.time; i++) {
      drawDrop(c, game.drops[i], game.time, sx, sy);
    }
    for (const event of effects) drawEffect(c, event, game.time - event.drop.land, sx, sy);
    const bounce = Math.sin(Math.PI * clamp((game.time - lastCatch) * 4, 0, 1));
    basket(c, game.x * sx, RIM * sy, Math.min(sx, 1.2 * sy),
      lowMotion ? 0 : lean, lowMotion ? 0 : bounce);
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio);
    width = view.clientWidth || WIDTH;
    height = view.clientHeight || HEIGHT;
    sx = width / WIDTH;
    sy = height / HEIGHT;
    canvas.width = sky.width = Math.round(width * dpr);
    canvas.height = sky.height = Math.round(height * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const skyCtx = sky.getContext("2d");
    skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintSky(skyCtx, width, height);
    draw(game.time);
  }

  function updateHud() {
    score.textContent = game.score;
    progress.style.width = Math.min(game.score / goal * 100, 100) + "%";
    combo.textContent = game.streak + " 连击";
    combo.classList.toggle("hot", game.streak >= STREAK);
    clock.textContent = Math.ceil(limit - game.time);
    clock.classList.toggle("urgent", limit - game.time <= 5);
  }

  function cheer(event) {
    const { drop, reached, bonus } = event;
    if (!reached && game.time - lastReact < 3) return;
    if (reached) react("doubleHeart", "过关啦！再接几颗喵～");
    else if (bonus) react("twinkle", game.streak + " 连击！好厉害！");
    else if (event.type === "catch" && drop.points === 3) react("singleHeart", "接到我的心啦～");
    else if (game.score < goal && game.score >= goal - 4 && event.type === "catch") {
      react("cheer", "快够啦，再加把劲喵！");
    } else if (event.type === "catch" && game.catches % 6 === 2) react("kittenPaws", "接得好！碰个爪爪～");
    else if (game.misses === 3) react("tilt", "慢慢来，瞄准下一颗～");
    else return;
    lastReact = game.time;
  }

  function tick(now) {
    if (signal.aborted || game.phase === "paused") return;
    if (game.phase === "ready") {
      if (now - last >= 1000 / 30) {
        draw(now / 1000);
        last = now;
      }
      if (!lowMotion) frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    const beforeX = game.x;
    const direction = Number(keys.has("ArrowRight") || keys.has("KeyD")) -
      Number(keys.has("ArrowLeft") || keys.has("KeyA"));
    const events = stepStars(game, dt, { direction, target: pointer });
    lean += (clamp((game.x - beforeX) * .017, -.105, .105) - lean) * Math.min(1, dt * 15);
    for (const event of events) {
      if (event.type === "finish") {
        updateHud();
        draw(game.time);
        pause.disabled = true;
        finish(event.result);
        return;
      }
      if (event.type === "catch") {
        lastCatch = event.drop.land;
        onCatch?.(event.bonus || event.drop.points === 3);
      }
      effects.push(event);
      cheer(event);
    }
    if (events.length || Number(clock.textContent) !== Math.ceil(limit - game.time)) updateHud();
    effects = effects.filter(e => game.time - e.drop.land < .66);
    draw(game.time);
    frame = requestAnimationFrame(tick);
  }

  function play() {
    if (!["ready", "paused"].includes(game.phase) || document.hidden) return;
    const first = game.phase === "ready";
    game.phase = "playing";
    hud.hidden = false;
    overlay.hidden = true;
    pause.disabled = false;
    view.focus({ preventScroll: true });
    if (first) react("lookAround", "星星来啦，接住喵！");
    last = performance.now();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  }

  function suspend({ type } = {}) {
    if (game.phase !== "playing") return;
    game.phase = "paused";
    keys.clear();
    pointer = null;
    cancelAnimationFrame(frame);
    pause.disabled = true;
    overlay.classList.add("paused");
    overlay.hidden = false;
    find("h3").textContent = "已暂停";
    start.textContent = "继续游戏";
    if (type !== "focusout") start.focus({ preventScroll: true });
  }

  function move(e) {
    if (game.phase !== "playing" || !e.isPrimary) return;
    if (e.type === "pointerdown") {
      e.preventDefault();
      view.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
    }
    const bounds = canvas.getBoundingClientRect();
    pointer = (e.clientX - bounds.left) / bounds.width * WIDTH;
    keys.clear();
  }
  const directions = ["ArrowLeft", "ArrowRight", "KeyA", "KeyD"];
  view.addEventListener("keydown", e => {
    if (e.altKey || e.ctrlKey || e.metaKey || game.phase === "done") return;
    if (directions.includes(e.code) && game.phase === "playing") {
      e.preventDefault();
      keys.add(e.code);
      pointer = null;
    } else if (e.code === "Space" || e.code === "KeyP") {
      e.preventDefault();
      if (!e.repeat) game.phase === "playing" ? suspend() : play();
    }
  }, { signal });
  window.addEventListener("keyup", e => keys.delete(e.code), { signal });
  view.addEventListener("focusout", e => {
    if (e.relatedTarget && !view.contains(e.relatedTarget)) suspend(e);
  }, { signal });
  window.addEventListener("blur", suspend, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
  }, { signal });
  canvas.addEventListener("pointerdown", move, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  start.addEventListener("click", play, { signal });
  pause.addEventListener("click", suspend, { signal });
  const observer = new ResizeObserver(resize);
  observer.observe(view);
  resize();
  last = performance.now();
  if (!lowMotion) frame = requestAnimationFrame(tick);
  start.focus({ preventScroll: true });
  return () => {
    controls.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    view.remove();
  };
}
