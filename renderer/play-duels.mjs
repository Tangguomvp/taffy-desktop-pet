const MEMORY = ["doubleHeart", "wave", "kittenPaws", "peace"];
const HANDS = ["rock", "scissors", "paper"];
const LABEL = {
  doubleHeart: "比心", wave: "招手", kittenPaws: "猫爪", peace: "剪刀手",
  rock: "石头", scissors: "剪刀", paper: "布",
};
const BEATS = { rock: "scissors", scissors: "paper", paper: "rock" };
const pick = (list, random) => list[Math.floor(random() * list.length)];
const MEMORY_RULES = {
  easy: { retries: 2, demoMs: 1650 },
  normal: { retries: 1, demoMs: 1280 },
  hard: { retries: 0, demoMs: 950 },
};
const levelOf = value => value === "easy" || value === "hard" ? value : "normal";

export function memoryGoal(difficulty) {
  const { retries } = MEMORY_RULES[levelOf(difficulty)];
  return "4 关 · " + (retries ? `${retries} 次重试` : "不可重试");
}

export function rpsGoal(difficulty) {
  if (difficulty === "easy") return "先赢两局 · 有提示";
  if (difficulty === "hard") return "先赢三局 · 会预判";
  return "率先赢两局";
}

function extend(sequence, random) {
  const choices = MEMORY.filter(id => id !== sequence.at(-1));
  return [...sequence, pick(choices, random)];
}

// 每次只接受当前阶段的输入。重播不会重新抽取，重试机会全程共享。
export function memoryTurn(state, event, random = Math.random, difficulty = "normal") {
  if (!state) {
    return { phase: "ready", sequence: [], answers: [], score: 0, ...MEMORY_RULES[levelOf(difficulty)] };
  }
  const { phase, answers, sequence, retries, score } = state;
  if (event === "primary") {
    if (phase === "ready") {
      return { ...state, phase: "watch", sequence: extend(extend([], random), random), index: 0 };
    }
    if (["paused", "answer", "retry", "passed"].includes(phase)) {
      return {
        ...state, phase: "watch", index: 0, answers: [],
        sequence: phase === "passed" ? extend(sequence, random) : sequence,
      };
    }
  }
  if (phase === "watch") {
    if (event === "blur") return { ...state, phase: "paused" };
    if (event === "tick") {
      return state.index + 1 < sequence.length
        ? { ...state, index: state.index + 1 }
        : { ...state, phase: "answer" };
    }
  }
  if (phase !== "answer" || !MEMORY.includes(event)) return state;
  const next = { ...state, answers: [...answers, event] };
  if (sequence[answers.length] !== event) {
    if (retries) return { ...next, phase: "retry", retries: retries - 1 };
    return {
      ...next, phase: "done",
      result: { score, won: false, summary: `通过了 ${score / 25} 关 · 第 ${answers.length + 1} 步是${LABEL[sequence[answers.length]]}` },
    };
  }
  if (next.answers.length < sequence.length) return next;
  if (sequence.length < 5) return { ...next, phase: "passed", score: score + 25 };
  return {
    ...next, phase: "done", score: score + 25,
    result: { score: score + 25, won: true, summary: "四关全通！最后五个动作也记住啦" },
  };
}

// 只参考上一局。轻松档提前排除一手，挑战档有四成机会专门克制上一次的选择。
function prepareHand(level, random, previous) {
  const predict = level === "hard" && previous && random() < .4;
  const opponent = predict ? HANDS.find(hand => BEATS[hand] === previous) : pick(HANDS, random);
  const excluded = level === "easy" ? pick(HANDS.filter(hand => hand !== opponent), random) : null;
  return { opponent, excluded };
}

// 小菲在每局开始时就选好出拳，失焦后恢复时沿用已锁定的选择。
export function rpsTurn(state, event, random = Math.random, difficulty = "normal") {
  if (!state) {
    const level = levelOf(difficulty);
    return {
      phase: "choose", round: 1, player: 0, pet: 0,
      level, target: level === "hard" ? 3 : 2, ...prepareHand(level, random),
    };
  }
  const { phase, move, opponent, round, level, target } = state;
  if (phase === "choose" && HANDS.includes(event)) return { ...state, phase: "locked", move: event };
  if (phase === "paused" && event === "primary") return { ...state, phase: "locked" };
  if (phase === "revealed" && event === "primary") {
    return {
      phase: "choose", round: round + 1, player: state.player, pet: state.pet,
      level, target, ...prepareHand(level, random, move),
    };
  }
  if (phase !== "locked") return state;
  if (event === "blur") return { ...state, phase: "paused" };
  if (event !== "tick") return state;
  const outcome = move === opponent ? "tie" : BEATS[move] === opponent ? "win" : "loss";
  const player = state.player + Number(outcome === "win");
  const pet = state.pet + Number(outcome === "loss");
  const next = { ...state, phase: "revealed", outcome, player, pet };
  if (player < target && pet < target) return next;
  const ties = round - player - pet;
  const summary = `你和小菲的比分是 ${player} 比 ${pet}${ties ? ` · ${ties} 局平手` : ""}`;
  return { ...next, phase: "done", result: { score: player, won: player === target, summary } };
}

// 手绘图案由卡片与答案槽共用，完全离线。
const heart = `<path fill="#ff879a" d="M40 67C34 64 9 49 9 30C9 11 30 8 40 25C50 8 71 11 71 30C71 46 52 61 40 67Z"/>
  <path fill="#dc5a78" stroke="none" d="M14 41Q44 72 69 29Q68 46 40 65Q21 54 14 41"/>
  <path stroke="#fff6e8" stroke-width="5" d="M18 30Q18 24 24 23"/>
  <path d="M30 37v3m20-3v3m-13 3q3 4 6 0"/>
  <path stroke="#eb4f70" stroke-width="4" d="M24 44h4m24 0h4"/>`;
const paw = `<g fill="#fff9f2">
  <path d="M13 47C5 45 4 26 14 26Q18 26 21 30C14 10 32 4 37 22C41 1 60 11 56 29C67 14 79 31 67 45C78 63 55 75 42 68C24 77 6 63 13 47Z"/>
  <g fill="#ff9eb4" stroke="#cf627f" stroke-width="1.8">
    <ellipse cx="17" cy="36" rx="4.2" ry="6.1" transform="rotate(-25 17 36)"/>
    <ellipse cx="29" cy="25" rx="5" ry="7.3" transform="rotate(-13 29 25)"/>
    <ellipse cx="46.5" cy="23" rx="5.1" ry="7.4" transform="rotate(6 46 23)"/>
    <ellipse cx="62" cy="34" rx="4.6" ry="6.6" transform="rotate(23 62 34)"/>
    <path d="M30 44Q39 29 49 43C64 52 56 65 45 60Q40 58 35 60C22 65 15 51 30 44Z"/>
  </g><path d="M33 48q2-4 5-4" stroke="#fff8ef"/></g>`;
const cuff = `<path d="M29 65q13 3 26 0l2 9q-16 4-30 0z" fill="#ffa7b3"/><path d="M34 69v3m7-3v4m7-4v3" stroke="#ffecda" stroke-width="2"/>`;
const palm = `<path d="M30 66C28 58 15 51 9 39C5 31 14 27 20 34L24 38L17 18C15 11 24 8 27 16L35 33L32 11C31 3 41 2 42 11L45 31L48 14C50 6 59 9 58 16L55 35L61 24C65 17 73 22 70 29L64 44C61 56 58 58 54 66Q42 69 30 66Z"/>
  <path d="M24 38q10 0 14 11m6-9q6-3 12-2" fill="none" stroke="#d88572" stroke-width="2.3"/>`;
const fist = `<path d="M29 66C19 57 14 48 14 36L15 26Q16 17 26 20C26 12 34 10 40 15Q49 8 54 19C66 16 68 24 68 32L66 45Q64 56 55 66Z"/>
  <path d="M26 20L26 33Q29 41 39 36Q47 41 53 36Q59 43 67 36M40 15L39 36M54 19L53 36"/>
  <path d="M15 44C10 29 18 25 26 28L42 34C51 40 42 49 31 44L27 43Q35 47 33 54"/>
  <path stroke="#fff9ef" d="M30 21v4m14-5v4m14 1v3"/>`;
const vHand = `<path d="M30 66C21 59 13 51 16 39Q17 34 23 34L16 15C13 6 23 2 28 11L40 34L48 11C52 1 63 5 60 15L54 33Q60 30 64 36C70 36 71 45 66 51Q62 60 55 66Z"/>
  <path d="M54 33Q47 36 46 43C45 48 52 52 56 48Q61 53 66 51M64 36Q59 39 56 48"/>
  <path d="M16 39Q19 33 25 34L41 37C50 41 44 50 34 48L29 47Q38 52 36 57"/>
  <path stroke="#fff9ef" d="M22 14l3 6m30-8l-2 7"/>`;
const art = {
  doubleHeart: heart, kittenPaws: paw, paper: palm + cuff, rock: fist + cuff,
  peace: vHand + cuff, scissors: vHand + cuff,
  wave: `<g transform="rotate(-11 40 54)">${palm}${cuff}</g>
    <path fill="none" stroke="#d89241" d="M62 8q6 4 8 10m-52 43q-6-2-9-9"/>`,
};

function icon(id) {
  return `<svg class="duel-icon" viewBox="0 0 80 80" aria-hidden="true" fill="#ffddbd"
    stroke="#714053" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
    ${art[id]}<path fill="#ffcb52" stroke="#cb7930" stroke-width="1.4"
      d="M11 8Q11 15 17 15Q11 16 11 22Q10 16 5 15Q10 14 11 8M69 55Q69 62 75 62Q69 63 69 69Q68 63 63 62Q68 61 69 55"/>
    </svg>`;
}

function memoryPanel(state) {
  const { phase, answers, sequence, score, index, retries } = state;
  const size = sequence.length || 2;
  const missed = phase === "retry" || state.result?.won === false;
  const hints = {
    ready: ["记住小菲的动作", "看完后按顺序点选，每过一关多一个动作", "开始挑战"],
    watch: [`第 ${index + 1} 个 · ${LABEL[sequence[index]]}`, "先看我做，等我停下再点哦"],
    paused: ["演示暂停了", "回来了？我们从这关开头看起", "重新演示"],
    answer: [`轮到你啦 · 选第 ${answers.length + 1} 个动作`, "按顺序点选或按数字键，重看会清空本次选择", "重看本关"],
    passed: ["完全同步！", "下一关会在刚才的顺序后再加一个动作", "下一关"],
    retry: ["差一点点！", `第 ${answers.length} 个是${LABEL[sequence[answers.length - 1]]}，这关再来一次吧`, "重试本关"],
    done: [missed ? "这回没跟上" : "默契满分！", state.result?.summary],
  };
  const [title, hint, button] = hints[phase];
  const slots = Array.from({ length: size }, (_, i) => {
    const active = phase === "watch" && i === index;
    const id = active ? sequence[i] : answers[i];
    const status = active ? "show" : id ? id === sequence[i] ? "right" : "wrong"
      : phase === "answer" && i === answers.length ? "current" : "";
    return `<span class="duel-slot ${status}">${id ? icon(id) : i + 1}</span>`;
  });
  return {
    header: `<b>第 ${size - 1} / 4 关</b><span>重试机会 × ${retries}</span><b>${score} 分</b>`,
    panel: `<strong>${title}</strong><div class="duel-sequence">${slots.join("")}</div><small>${hint}</small>`,
    button, active: phase === "watch" ? sequence[index] : null,
    footer: phase === "watch" ? `正在演示 · ${index + 1} / ${size}` : "挑战结束",
    enabled: phase === "answer",
  };
}

function rpsPanel(state) {
  const { phase, round, player, pet, outcome, move, opponent, target, excluded } = state;
  const locked = phase === "locked" || phase === "paused";
  const title = { win: "你赢一局！", loss: "小菲赢一局！", tie: "平局啦" }[outcome];
  const hint = excluded ? `提示 · 这局小菲不出${LABEL[excluded]}` :
    state.level === "hard" ? "小菲会预判上一手，记得换招哦" : "点选手势或按数字键，选好就出拳";
  function hand(name, points, id) {
    const stars = `<i class="duel-pips">${Array.from({ length: target }, (_, i) => `<i class="${points > i ? "filled" : ""}"></i>`).join("")}</i>`;
    const picture = outcome ? icon(id) : locked ? icon("rock") : `<i class="duel-concealed">?</i>`;
    return `<div class="duel-side"><b>${name} ${stars}</b>${picture}<small>${outcome ? LABEL[id] : locked ? "已锁定" : name === "你" ? "请选择" : "藏好啦"}</small></div>`;
  }
  return {
    header: `<b>第 ${round} 局</b><span>${target === 3 ? "五局三胜" : "三局两胜"} · 平局加赛</span><b>${player} 比 ${pet}</b>`,
    panel: `${hand("你", player, move)}<div class="duel-vs"><i>VS</i>
      <strong>${title || (phase === "paused" ? "已暂停" : locked ? "一、二、三" : "一起出拳")}</strong></div>${hand("小菲", pet, opponent)}`,
    button: phase === "revealed" ? outcome === "tie" ? "平局加赛" : "下一局"
      : phase === "paused" ? "继续揭晓" : null,
    active: locked || outcome ? move : null,
    footer: phase === "choose" ? hint : locked ? "出拳已锁定" : "对决结束",
    enabled: phase === "choose",
  };
}

function memoryCue(state) {
  switch (state.phase) {
    case "ready": return ["wave", "来试试我们的默契吧！"];
    case "watch": return [state.sequence[state.index], `${state.index + 1} · ${LABEL[state.sequence[state.index]]}！`, (state.demoMs - 80) / 1000];
    case "answer": return state.answers.length ? null : ["idle", "到你啦，记得顺序吗？"];
    case "passed": return ["cheer", "全对啦！再加一个？", 1.5];
    case "retry": return ["idle", "再看我做一遍吧～"];
    case "done": return state.result.won ? ["doubleHeart", "我们好有默契呀！", 1.5] : ["wave", "下次再来挑战吧～", 1.5];
    case "paused": return ["idle", "等你回来～"];
  }
}

function rpsCue(state) {
  switch (state.phase) {
    case "choose": return ["idle", state.round === 1 ? "猜猜我藏了什么？" : "我选好啦！"];
    case "locked": return ["idle", "石头、剪刀、布！"];
    case "paused": return ["idle", "等你回来再揭晓～"];
    default: return [state.opponent, { tie: "咦，想到一起了！", win: "哇，你猜中啦！", loss: "嘿嘿，我赢啦！" }[state.outcome], 1.5];
  }
}

function mount(root, { react, finish, difficulty = "normal" }, { mode, cards, turn, panel, cue }) {
  const game = document.createElement("div");
  game.className = `duel-game duel-${mode}`;
  game.innerHTML = `<div class="duel-layout">
    <div class="duel-header"></div>
    <div class="duel-arena" aria-live="polite" aria-atomic="true"></div>
    <div class="duel-cards">${cards.map((id, i) => `<button type="button" data-move="${id}" aria-keyshortcuts="${i + 1}">
      <kbd aria-hidden="true">${i + 1}</kbd>${icon(id)}<span>${LABEL[id]}</span></button>`).join("")}</div>
    <div class="duel-footer"><button type="button" data-primary></button><span></span></div>
  </div>`;
  root.append(game);
  const header = game.querySelector(".duel-header");
  const arena = game.querySelector(".duel-arena");
  const choices = [...game.querySelectorAll("[data-move]")];
  const primary = game.querySelector("[data-primary]");
  const caption = game.querySelector(".duel-footer span");
  const listeners = new AbortController();
  const { signal } = listeners;
  let state;
  let timer;
  function dispatch(event) {
    if (signal.aborted) return;
    const next = turn(state, event, Math.random, difficulty);
    if (state === next) return;
    state = next;
    clearTimeout(timer);
    const view = panel(state);
    game.dataset.phase = state.phase;
    header.innerHTML = view.header;
    arena.innerHTML = view.panel;
    for (const button of choices) {
      button.disabled = !view.enabled;
      button.classList.toggle("is-active", button.dataset.move === view.active);
    }
    primary.hidden = !view.button;
    primary.disabled = !view.button;
    primary.textContent = view.button || "";
    caption.hidden = !!view.button;
    caption.textContent = view.footer;
    const reaction = cue(state);
    if (state.phase === "watch" || state.phase === "locked") {
      timer = setTimeout(() => dispatch("tick"), state.phase === "watch" ? state.demoMs : 850);
    } else if (state.result) {
      timer = setTimeout(() => finish(state.result), 1650);
    }
    if (reaction) react(...reaction);
  }
  game.addEventListener("click", e => {
    const button = e.target.closest("button");
    if (!button || button.disabled) return;
    // 不把同一张卡片上的鼠标双击算作两个动作。
    if (e.detail > 1 && button.dataset.move === state.answers?.at(-1)) return;
    dispatch(button.dataset.move || "primary");
  }, { signal });
  window.addEventListener("keydown", e => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented) return;
    if (e.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
    const choice = choices[Number(e.key) - 1];
    if (choice && !choice.disabled) {
      e.preventDefault();
      dispatch(choice.dataset.move);
    }
  }, { signal });
  window.addEventListener("blur", () => dispatch("blur"), { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) dispatch("blur");
  }, { signal });
  dispatch("init");
  return () => {
    listeners.abort();
    clearTimeout(timer);
    game.remove();
  };
}

export function mountMemory(root, callbacks) {
  return mount(root, callbacks, { mode: "memory", cards: MEMORY, turn: memoryTurn, panel: memoryPanel, cue: memoryCue });
}

export function mountRps(root, callbacks) {
  return mount(root, callbacks, { mode: "rps", cards: HANDS, turn: rpsTurn, panel: rpsPanel, cue: rpsCue });
}
