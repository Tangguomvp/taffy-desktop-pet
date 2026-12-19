const ROUNDS = 6;
const RULES = {
  easy:   { goal: 3, bite: 1600 },
  normal: { goal: 4, bite: 1100 },
  hard:   { goal: 5, bite: 760 },
};

const rulesFor = difficulty => Object.hasOwn(RULES, difficulty) ? RULES[difficulty] : RULES.normal;
export function fishingGoal(difficulty) {
  return `${ROUNDS} 竿 · 钓到 ${rulesFor(difficulty).goal} 条`;
}

export function createFishing(difficulty, random = Math.random) {
  return {
    ...rulesFor(difficulty), phase: "ready", round: 0, caught: 0, score: 0, streak: 0, best: 0,
    // 两条锦鲤分别出现在前半场和后半场，第一竿留给玩家熟悉节奏。
    koi: [random() < .5 ? 2 : 3, random() < .5 ? 5 : 6],
  };
}

function cast(state, round, random) {
  return {
    ...state, phase: "wait", round, gold: state.koi.includes(round),
    delay: 1250 + Math.floor(random() * 1400),
  };
}

function nextCast(state, random) {
  if (state.round < ROUNDS) return cast(state, state.round + 1, random);
  const { score, caught, goal, best } = state;
  return {
    ...state, phase: "done",
    result: { won: caught >= goal, score, summary: `${ROUNDS} 竿钓到 ${caught} 条鱼，最多连续钓到 ${best} 条` },
  };
}

// 每一竿只认一次提竿。切换窗口时未判定的这一竿重抛，已判定的不重复得分。
export function fishingTurn(state, event, random = Math.random) {
  const { phase, round } = state;
  if (phase === "done") return state;
  if (phase === "ready") return event === "reel" ? cast(state, 1, random) : state;
  if (phase === "paused") {
    if (event !== "reel") return state;
    return state.settled ? nextCast(state, random) : cast(state, round, random);
  }
  if (event === "pause") return { ...state, phase: "paused", settled: phase === "hit" || phase === "miss" };
  if (phase === "hit" || phase === "miss") return event === "tick" ? nextCast(state, random) : state;
  if (phase === "wait" && event === "tick") return { ...state, phase: "bite", delay: state.bite };
  if (phase === "bite" && event === "reel") {
    const streak = state.streak + 1;
    const bonus = Math.min(4, streak - 1);
    const gain = (state.gold ? 15 : 10) + bonus;
    return {
      ...state, phase: "hit", delay: 1400, bonus, gain, score: state.score + gain,
      caught: state.caught + 1, streak, best: Math.max(streak, state.best),
    };
  }
  if (event === "tick" || event === "reel") {
    return { ...state, phase: "miss", early: phase === "wait", streak: 0, delay: 1300 };
  }
  return state;
}

// 池塘背景与浮漂分开，浮漂的水纹、鱼影和提竿都以同一个落点为中心。
const pond = `
<svg class="pond-water" viewBox="0 0 440 270" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <g id="pond-koi" stroke="#934339" stroke-width="2.5" stroke-linejoin="round">
      <path fill="var(--fin)" d="M-7 -18Q-3 -33 13 -30L20 -16M-12 16Q-4 34 12 24L7 14M30 0Q43 -21 58 -21Q49 0 58 21Q40 18 30 0Z"/>
      <path fill="#fff6d2" d="M-44 0C-37 -27 3 -35 36 0C3 35 -39 25 -44 0Z"/>
      <path fill="var(--scale)" stroke="none" d="M-35 -11Q-23 -25 -2 -19Q-3 -7 -17 -6Q-26 -3 -35 -11M-1 -9Q1 -14 8 -16Q17 -13 19 -8C12 8 -8 5 -1 -9M-3 8Q5 4 15 9Q5 17 1 17Q-5 14 -3 8M24 -7L34 0L21 10Q17 -1 24 -7"/>
      <path fill="var(--fin)" d="M-13 2Q0 1 2 13Q-14 14 -13 2"/>
      <circle cx="-28" cy="-1" r="4" fill="#533542" stroke="none"/><circle cx="-29" cy="-2" r="1.5" fill="white" stroke="none"/>
      <path d="M-35 6Q-32 10 -29 6" fill="none" stroke-linecap="round" stroke-width="2"/>
    </g>
  </defs>
  <g class="pond-shadow">
    <path fill="#1b7390" d="M-40 0Q-24 -27 25 -3L44 -13L39 0L44 13L25 3Q-24 27 -40 0Z"/>
  </g>
  <g transform="translate(220 178)" fill="none" stroke="#e9ffff" stroke-width="2.4">
    <ellipse class="pond-wave" rx="52" ry="13"/>
    <ellipse rx="27" ry="6"/>
  </g>
  <g class="pond-tackle">
    <path class="pond-line" d="M220 129Q244 83 346 103" fill="none" stroke="#fffdea" stroke-width="2"/>
    <path d="M346 103Q437 113 498 220" fill="none" stroke="#894842" stroke-width="13" stroke-linecap="round"/>
    <path d="M346 103Q437 113 498 220" fill="none" stroke="#ffc477" stroke-width="8" stroke-linecap="round"/>
    <path d="M354 98L352 109M364 99L362 111M396 110L391 121" stroke="#bc545e" stroke-width="5"/>
    <g class="pond-bob">
      <ellipse cx="220" cy="179" rx="18" ry="4" fill="#14758c" opacity=".28"/>
      <path d="M220 157V128" stroke="#743449" stroke-linecap="round" stroke-width="5"/>
      <circle cx="220" cy="127" r="6.5" fill="#ffcb52" stroke="#913944" stroke-width="2.6"/>
      <ellipse cx="220" cy="161" rx="17" ry="19" fill="#fff7d9" stroke="#943948" stroke-width="3"/>
      <path d="M204 161a16 18 0 0 1 32 0q-16 5 -32 0Z" fill="#ef4953"/>
      <path d="M210 155Q211 151 216 150" stroke="white" stroke-width="4" stroke-linecap="round" fill="none"/>
    </g>
  </g>
  <g class="pond-splash" fill="#f4fffe">
    <path d="M178 178Q158 176 151 156Q174 159 178 178M249 174Q253 150 273 148Q269 171 249 174M189 167Q176 153 181 144Q193 148 189 167"/>
    <circle cx="142" cy="143" r="5"/><circle cx="273" cy="169" r="4"/><circle cx="264" cy="139" r="4"/>
  </g>
  <use class="pond-fish" href="#pond-koi"/>
</svg>`;

function prompts(s) {
  switch (s.phase) {
    case "ready": return ["浮漂下沉时收竿", `${ROUNDS} 竿钓到 ${s.goal} 条就赢，点击按钮或按空格`, "开始钓鱼"];
    case "wait": return [s.gold ? "锦鲤出没…" : "静静等一等…",
      s.gold ? "金色锦鲤值 15 分，等咬钩再收竿" : "看到「咬钩啦」再收竿，太早会把鱼吓跑", "收竿"];
    case "bite": return ["咬钩啦！", "现在点击收竿或按空格！", "收竿！"];
    case "hit": return [`${s.gold ? "金色锦鲤" : "小花鱼"} +${s.gain} 分`,
      s.bonus ? `连续钓到 ${s.streak} 条，连钓加了 ${s.bonus} 分！` : "连续钓到鱼能加分哦", s.round === ROUNDS ? "准备结算" : "准备下一竿"];
    case "miss": return [s.early ? "收得太早啦" : "鱼儿溜走啦", s.early ? "看到「咬钩啦」再收竿" : "下次提竿再快一点点～",
      s.round === ROUNDS ? "准备结算" : "准备下一竿"];
    case "paused": return ["已暂停", s.settled ? "刚才那一竿的成绩已经记下啦" : "这一竿可以重新抛哦", "继续"];
  }
}

function respond(state, react) {
  switch (state.phase) {
    case "ready": return react("wave", "陪我去池塘边钓鱼吧！");
    case "wait": return react("lookAround", state.gold ? "金灿灿的尾巴，是锦鲤喵！" : "嘘，鱼儿要过来了…");
    case "bite": return react("eureka", "快，收竿！", 1.3);
    case "hit": return react(state.gold ? "twinkle" : "cheer", state.gold ? "钓到锦鲤，一起许愿吧！" :
      state.streak > 1 ? "又钓到一条，好厉害呀！" : "今晚有鱼吃啦！", 1.4);
    case "miss": return react("tilt", state.early ? "别急，还没咬钩呢～" : "咦？鱼跑哪儿去了？", 1.3);
    case "paused": return react("idle", "我帮你看着鱼竿～");
  }
}

export function mountFishing(area, { react, finish, onCatch, difficulty }) {
  const game = document.createElement("section");
  game.className = "pond-game";
  game.innerHTML = `
    <div class="pond-hud">
      <b data-round></b><span data-catch></span><b data-score></b>
      <button type="button" data-pause aria-label="暂停钓鱼" title="暂停钓鱼"></button>
    </div>
    <div class="pond-scene">${pond}
      <strong class="pond-cue" role="status"></strong>
      <div class="pond-clock" aria-hidden="true"></div>
    </div>
    <div class="pond-controls">
      <span></span>
      <button type="button" data-reel aria-keyshortcuts="Space"><b></b><kbd>空格</kbd></button>
    </div>`;
  area.append(game);
  const find = selector => game.querySelector(selector);
  const reel = find("[data-reel]"), pause = find("[data-pause]");
  const listeners = new AbortController();
  const { signal } = listeners;
  let state = createFishing(difficulty);
  let timer, deadline;
  function render() {
    clearTimeout(timer);
    const { phase, delay } = state;
    if (phase === "done") return finish(state.result);
    const [cue, hint, action] = prompts(state);
    game.dataset.phase = phase;
    game.dataset.gold = String(!!state.gold);
    game.style.setProperty("--cast", (delay || 1600) + "ms");
    find("[data-round]").textContent = `第 ${state.round || 1} / ${ROUNDS} 竿`;
    find("[data-catch]").textContent = `已钓 ${state.caught} 条 · 目标 ${state.goal} 条`;
    find("[data-score]").textContent = state.score + " 分";
    find(".pond-cue").textContent = cue;
    find(".pond-controls span").textContent = hint;
    find("[data-reel] b").textContent = action;
    reel.setAttribute("aria-disabled", String(phase === "hit" || phase === "miss"));
    pause.disabled = phase === "paused" || phase === "ready";
    if (!pause.disabled) {
      deadline = performance.now() + delay;
      timer = setTimeout(() => dispatch("tick"), delay);
    }
    if (phase === "hit") onCatch?.(state.gold || state.streak >= 3);
    respond(state, react);
  }
  function dispatch(event) {
    if (signal.aborted) return;
    // 在窗口忙碌、计时回调被延迟时，也按可见倒计时判定。
    if (event === "reel" && state.phase === "bite" && performance.now() >= deadline) event = "tick";
    const next = fishingTurn(state, event);
    if (next === state) return;
    state = next;
    render();
  }
  const suspend = () => dispatch("pause");
  pause.addEventListener("click", () => {
    suspend();
    reel.focus({ preventScroll: true });
  }, { signal });
  reel.addEventListener("click", event => {
    if (event.detail > 1 && state.phase === "wait") return;
    dispatch("reel");
  }, { signal });
  window.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.defaultPrevented) return;
    if (event.target !== document.body && event.target !== reel && event.target !== window) return;
    if (event.code !== "Space" && event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) dispatch("reel");
  }, { signal });
  window.addEventListener("blur", suspend, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
  }, { signal });
  render();
  reel.focus({ preventScroll: true });
  return () => {
    listeners.abort();
    clearTimeout(timer);
    game.remove();
  };
}
