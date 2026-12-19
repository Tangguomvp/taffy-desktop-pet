import { playSound } from "./sound.mjs";

// 每拍只有一条轨道，判定区间互不重叠，鼠标也可以完整演奏。
const TEMPO = {
  easy:   { bpm: 80,  count: 20, goal: 12, tolerance: .285 },
  normal: { bpm: 104, count: 28, goal: 20, tolerance: .206 },
  hard:   { bpm: 132, count: 36, goal: 29, tolerance: .146 },
};
const KEYS = ["A", "S", "D"];
const COUNT_IN = 3;
const rules = difficulty => Object.hasOwn(TEMPO, difficulty) ? TEMPO[difficulty] : TEMPO.normal;

export function rhythmGoal(difficulty) {
  const { count, goal } = rules(difficulty);
  return `${count} 拍 · 命中 ${goal} 拍`;
}

export function createRhythm(difficulty, random = Math.random) {
  const rule = rules(difficulty);
  const period = 60 / rule.bpm;
  const notes = [];
  // 三拍一轮，轮流走遍三个键。相邻两轮之间也不连按同一个键。
  while (notes.length < rule.count) {
    const lanes = [0, 1, 2];
    while (lanes.length && notes.length < rule.count) {
      const options = lanes.filter(x => x !== notes.at(-1)?.lane);
      const lane = options[Math.floor(random() * options.length)];
      notes.push({ lane, time: (COUNT_IN + notes.length) * period });
      lanes.splice(lanes.indexOf(lane), 1);
    }
  }
  return {
    ...rule, notes, period, time: 0, next: 0, phase: "ready",
    hits: 0, score: 0, combo: 0, best: 0, perfect: 0,
  };
}

// 渲染和按键共用同一条时间线。即使两帧之间按下按键，也在按下时判定。
export function stepRhythm(game, seconds, lane) {
  if (game.phase !== "playing" || !Number.isFinite(seconds) || seconds < 0) return [];
  const events = [];
  game.time += seconds;
  function miss() {
    const note = game.notes[game.next++];
    game.combo = 0;
    events.push({ type: "miss", lane: note.lane });
  }
  while (game.next < game.count && game.time > game.notes[game.next].time + game.tolerance) miss();
  const note = game.notes[game.next];
  if (note && Number.isInteger(lane) && KEYS[lane] && game.time >= note.time - game.tolerance) {
    // 一拍一次机会，不能同时按三个键碰运气。
    if (lane !== note.lane) miss();
    else {
      game.next++;
      game.hits++;
      game.combo++;
      game.best = Math.max(game.best, game.combo);
      const perfect = Math.abs(game.time - note.time) <= game.tolerance * .45;
      if (perfect) game.perfect++;
      const bonus = game.combo % 4 === 0;
      const points = (perfect ? 5 : 3) + (bonus ? 3 : 0);
      game.score += points;
      events.push({ type: "hit", lane, points, perfect, bonus });
    }
  }
  // 最后一拍的反馈展示一拍再结算。
  if (game.time >= game.notes.at(-1).time + game.period) {
    game.phase = "done";
    events.push({ type: "finish", result: {
      won: game.hits >= game.goal, score: game.score,
      summary: `命中 ${game.hits}/${game.count} 拍 · 完美 ${game.perfect} 拍 · 最高 ${game.best} 连击`,
    } });
  }
  return events;
}

const paw = `<svg aria-hidden="true" viewBox="0 0 64 64">
  <g fill="currentColor" stroke="#44254e" stroke-width="2.2" stroke-linejoin="round">
    <ellipse cx="11" cy="26" rx="6.1" ry="8.6" transform="rotate(-23 11 26)"/>
    <ellipse cx="24" cy="15" rx="6.4" ry="9.1" transform="rotate(-11 24 15)"/>
    <ellipse cx="40" cy="15" rx="6.4" ry="9.1" transform="rotate(11 40 15)"/>
    <ellipse cx="53" cy="26" rx="6.1" ry="8.6" transform="rotate(23 53 26)"/>
    <path d="M12 48C12 41 18 40 21 35C23 30 26 27 32 27S41 30 43 35C46 40 52 41 52 48C52 58 44 60 38 57Q32 54 26 57C20 60 12 58 12 48Z"/>
  </g>
  <path fill="none" stroke="white" stroke-width="3.3" stroke-linecap="round" opacity=".8"
    d="M9 23l1-1M22 13l.8-2M38 13l.8-2M51 24l1-2M18 48q0-3 5-6"/>
  <path fill="#fffaf3" d="M32 48C22 41 29 36 32 40C35 36 42 41 32 48Z"/>
</svg>`;

const music = `<svg aria-hidden="true" viewBox="0 0 44 44" fill="currentColor">
  <path d="M13 13Q13 10 16 9L36 5Q39 4 39 8V28A8 6 -20 1 1 35 23V14L17 18V33A8 6 -20 1 1 13 28Z"/>
  <path d="M6 9L8 4L10 9L14 11L10 13L8 18L6 13L2 11Z" fill="#ffb6ca"/>
</svg>`;

export function mountRhythm(area, { react, finish, onCatch, difficulty }) {
  const game = createRhythm(difficulty);
  const view = document.createElement("div");
  view.className = "rhythm-game";
  view.tabIndex = -1;
  view.innerHTML = `
    <div class="rhythm-intro">${music}<span>${game.count} 拍 · 命中 <b>${game.goal}</b> 拍过关</span>
      <small>${game.bpm} BPM</small>
    </div>
    <div class="rhythm-hud" hidden>
      <span>命中 <b data-hits>0</b> / ${game.goal}</span>
      <span><b data-combo>0</b> 连击</span><span><b data-score>0</b> 分</span>
      <button type="button" aria-label="暂停" title="暂停（空格）" data-rhythm-pause></button>
      <i></i>
    </div>
    <div class="rhythm-lanes">
      ${KEYS.map((key, lane) => `<button type="button" data-rhythm-lane="${lane}" aria-label="${key} 轨道" aria-keyshortcuts="${key}" disabled>
        <span class="rhythm-ring"></span><kbd>${key}</kbd><span class="rhythm-grade"></span>
      </button>`).join("")}
      <div class="rhythm-cover" hidden>已暂停</div>
    </div>
    <div class="rhythm-footer">
      <span>爪印进圈时，按 A S D 或点轨道</span>
      <button type="button" data-rhythm-start>开始演奏</button>
    </div>`;
  area.append(view);
  const find = s => view.querySelector(s);
  const lanes = [...view.querySelectorAll("[data-rhythm-lane]")];
  const start = find("[data-rhythm-start]"), pause = find("[data-rhythm-pause]");
  const caption = find(".rhythm-footer span"), progress = find(".rhythm-hud i");
  const intro = find(".rhythm-intro"), hud = find(".rhythm-hud"), cover = find(".rhythm-cover");
  const hits = find("[data-hits]"), combo = find("[data-combo]"), score = find("[data-score]");
  const events = new AbortController(), { signal } = events;
  const quiet = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 同时最多四个音符在场，按谱面顺序复用节点。预览展示第一组真实落点。
  const tokens = Array.from({ length: COUNT_IN + 1 }, () => {
    const node = document.createElement("span");
    node.className = "rhythm-note";
    node.innerHTML = paw;
    return node;
  });
  let frame, last, beat = -1, resume = 0;

  function draw() {
    const time = game.phase === "ready" ? game.notes[0].time : game.time;
    for (const [index, token] of tokens.entries()) {
      const note = game.notes[game.next + index];
      const wait = note ? (note.time - time) / game.period : Infinity;
      token.hidden = wait > COUNT_IN || (game.phase === "ready" && index === COUNT_IN);
      if (token.hidden) continue;
      const lane = lanes[note.lane];
      if (token.parentNode !== lane) lane.append(token);
      token.style.top = (76 - wait * 28) + "%";
    }
    const upcoming = game.notes[game.next];
    for (const [i, lane] of lanes.entries()) {
      lane.toggleAttribute("data-ready", game.phase === "playing" && resume <= 0 &&
        upcoming?.lane === i && time >= upcoming.time - game.tolerance);
    }
  }

  function feedback(event) {
    const lane = lanes[event.lane];
    const label = lane.querySelector(".rhythm-grade");
    const hit = event.type === "hit";
    label.textContent = hit ? (event.perfect ? "完美" : "接住") + " +" + event.points : "错过啦";
    label.classList.toggle("miss", !hit);
    label.animate(quiet ? [{opacity: 1}, {opacity: 0}] : [
      { opacity: 0, transform: "translateY(8px)" },
      { opacity: 1, transform: "translateY(0)", offset: .15 },
      { opacity: 1, transform: "translateY(-4px)", offset: .68 },
      { opacity: 0, transform: "translateY(-13px)" },
    ], 515);
    if (!hit) return;
    onCatch?.(event.bonus);
    if (!quiet) lane.querySelector(".rhythm-ring").animate([
      { scale: "1", boxShadow: "0 0 0 0 currentColor" },
      { scale: "1.15", boxShadow: "0 0 0 6px currentColor", offset: .28 },
      { scale: "1", boxShadow: "0 0 0 16px transparent" },
    ], 330);
  }

  function advance(lane) {
    if (signal.aborted || game.phase !== "playing") return;
    const now = performance.now();
    let elapsed = (now - last) / 1000;
    last = now;
    if (resume > 0) {
      resume -= elapsed;
      if (resume > 0) {
        caption.textContent = "准备继续 · " + Math.ceil(resume / game.period);
        return;
      }
      elapsed = -resume;
    }
    const updates = stepRhythm(game, elapsed, lane);
    const pulse = Math.floor(game.time / game.period);
    if (beat !== pulse && game.phase === "playing") {
      beat = pulse;
      const downbeat = (beat - COUNT_IN) % 4 === 0;
      playSound("thud", downbeat ? .46 : .28);
      if (beat >= COUNT_IN && (beat - COUNT_IN) % 8 === 0) {
        const bar = (beat - COUNT_IN) / 8;
        const message = bar === 0 ? "一起踩着节拍跳！" : game.combo >= 4 ?
          `${game.combo} 连击！好有默契喵！` : "下一拍，跟我来～";
        react(["dance", "shuffle", "groove"][bar % 3], message, game.period * 8);
      }
    }
    for (const event of updates) {
      if (event.type === "finish") {
        view.dataset.phase = "done";
        finish(event.result);
        return;
      }
      feedback(event);
    }
    if (updates.length) {
      hits.textContent = game.hits;
      hits.classList.toggle("goal", game.hits >= game.goal);
      combo.textContent = game.combo;
      score.textContent = game.score;
      progress.style.width = 100 * game.next / game.count + "%";
    }
    caption.textContent = beat < COUNT_IN ? "准备 · " + (COUNT_IN - beat) :
      `第 ${beat - COUNT_IN + 1} / ${game.count} 拍　·　每 4 连击加 3 分`;
    draw();
  }

  function tick() {
    advance();
    if (!signal.aborted && game.phase === "playing") frame = requestAnimationFrame(tick);
  }
  function play() {
    if (signal.aborted || document.hidden || !["ready", "paused"].includes(game.phase)) return;
    resume = game.phase === "paused" ? 2 * game.period : 0;
    game.phase = view.dataset.phase = "playing";
    hud.hidden = pause.disabled = false;
    intro.hidden = start.hidden = cover.hidden = true;
    for (const lane of lanes) lane.disabled = false;
    view.focus({ preventScroll: true });
    react("kittenPaws", resume ? "要接着跳咯！" : "三、二、一，准备好了吗？", resume || 3 * game.period);
    last = performance.now();
    tick();
  }
  function suspend() {
    if (game.phase !== "playing") return;
    cancelAnimationFrame(frame);
    game.phase = view.dataset.phase = "paused";
    pause.disabled = true;
    for (const lane of lanes) lane.disabled = true;
    start.hidden = cover.hidden = false;
    caption.textContent = "休息一下，回来再接着跳～";
    start.textContent = "继续演奏";
    react("idle", "小菲在这里等你喵～");
    draw();
  }
  for (const [lane, button] of lanes.entries()) {
    button.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      advance(lane);
    }, { signal });
    button.addEventListener("click", e => {
      if (e.detail === 0) advance(lane);
    }, { signal });
  }
  window.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
        e.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
    const lane = KEYS.findIndex(key => e.code === "Key" + key || e.key.toUpperCase() === key);
    if (lane >= 0 && game.phase === "playing") {
      e.preventDefault();
      if (!e.repeat) advance(lane);
    } else if (e.code === "Space" && (e.target === window || e.target === document.body || view.contains(e.target))) {
      e.preventDefault();
      if (!e.repeat) game.phase === "playing" ? suspend() : play();
    }
  }, { signal });
  start.addEventListener("click", play, { signal });
  pause.addEventListener("click", suspend, { signal });
  window.addEventListener("blur", suspend, { signal });
  document.addEventListener("visibilitychange", () => { if (document.hidden) suspend(); }, { signal });
  view.dataset.phase = game.phase;
  draw();
  react("kittenPaws", "跟着小菲，拍拍小猫爪！");
  start.focus({ preventScroll: true });
  return () => {
    events.abort();
    cancelAnimationFrame(frame);
    for (const animation of view.getAnimations({ subtree: true })) animation.cancel();
    view.remove();
  };
}
