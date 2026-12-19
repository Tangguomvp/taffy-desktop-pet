import { GAMES, GAME_IDS, DIFFICULTIES, VISIT_SPEEDS, AFFECTION_RATES, playOptions, enabledGames } from "./play-options.mjs";

const SIZE_LABELS = ["很小", "小", "中", "大"];

const alwaysOnTopEl = document.getElementById("alwaysOnTop");
const walkModeEl = document.getElementById("walkMode");
const visitModeEl = document.getElementById("visitMode");
const sizesEl = document.getElementById("sizes");
const apiKeyEl = document.getElementById("apiKey");
const keyHintEl = document.getElementById("keyHint");
const saveKeyEl = document.getElementById("saveKey");
const versionEl = document.getElementById("version");
const buildEl = document.getElementById("build");
const updateHintEl = document.getElementById("updateHint");
const checkUpdateEl = document.getElementById("checkUpdate");
const installUpdateEl = document.getElementById("installUpdate");
const actionsEl = document.getElementById("actions");
const outfitsEl = document.getElementById("outfits");
const gazeEl = document.getElementById("gaze");
const autoStartEl = document.getElementById("autoStart");
const scaleEl = document.getElementById("scale");
const scaleValueEl = document.getElementById("scaleValue");
const opacityEl = document.getElementById("opacity");
const opacityValueEl = document.getElementById("opacityValue");
const soundMutedEl = document.getElementById("soundMuted");
const soundVoiceEl = document.getElementById("soundVoice");
const soundVolumeEl = document.getElementById("soundVolume");
const soundVolumeValueEl = document.getElementById("soundVolumeValue");
const agentCurlEl = document.getElementById("agentCurl");
const agentHintEl = document.getElementById("agentHint");
const copyAgentEl = document.getElementById("copyAgent");
const visitPaces = ["visitPace", "hugPace", "kissPace"].map(id => document.getElementById(id));
const visitSwitches = ["bondCling", "eyeRub"].map(id => document.getElementById(id));
const gamesEnabled = document.getElementById("gamesEnabled");
const toggles = document.getElementById("gameToggles");
const levels = document.getElementById("levels");
const displayPrefs = document.getElementById("playOptions");
const gameHint = document.getElementById("gameHint");

function focusPlay() {
  displayPrefs.focus({ preventScroll: true });
  displayPrefs.scrollIntoView({ block: "start" });
}
window.pet.onPlaySettings?.(focusPlay);
document.getElementById("playJump").addEventListener("click", focusPlay);
for (const select of visitPaces) {
  const choices = select.id === "visitPace" ? VISIT_SPEEDS : AFFECTION_RATES;
  for (const [key, title] of Object.entries(choices)) select.add(new Option(title, key));
}
toggles.innerHTML = GAME_IDS.map(id => `<label>
  <svg aria-hidden="true"><use href="./play-art.svg#${id}"/></svg>${GAMES[id]}
  <input data-game="${id}" type="checkbox" role="switch">
</label>`).join("");
levels.innerHTML = Object.entries(DIFFICULTIES).map(([id, name]) =>
  `<button type="button" data-level="${id}">${name}</button>`).join("");

async function savePlay(patch) {
  try { paint(await window.pet.setSettings(patch)); }
  catch {
    try { paint(await window.pet.getSettings()); } catch { /* 保留界面供重试 */ }
    gameHint.textContent = "没能保存设置，请重试。";
  }
}
gamesEnabled.onchange = () => savePlay({ gamesEnabled: gamesEnabled.checked });
toggles.onchange = () => savePlay({
  hiddenGames: [...toggles.querySelectorAll("input:not(:checked)")].map(el => el.dataset.game),
});
levels.onclick = e => {
  if (e.target.dataset.level) savePlay({ gameDifficulty: e.target.dataset.level });
};
for (const select of visitPaces) select.onchange = () => savePlay({ [select.id]: select.value });
for (const input of visitSwitches) input.onchange = () => savePlay({ [input.id]: input.checked });

function paintPlay(settings) {
  const options = playOptions(settings);
  gamesEnabled.checked = options.gamesEnabled;
  document.getElementById("gamePreferences").hidden = !options.gamesEnabled;
  const count = enabledGames(options).length;
  document.getElementById("gameCount").textContent = options.gamesEnabled ? count + " / " + GAME_IDS.length : "";
  for (const input of toggles.querySelectorAll("input")) input.checked = !options.hiddenGames.includes(input.dataset.game);
  for (const button of levels.children) button.setAttribute("aria-pressed", button.dataset.level === options.gameDifficulty);
  document.getElementById("difficultyHint").textContent = ({
    easy: "留出更多反应时间，从下一局生效。",
    normal: "保持经典规则，难度从下一局生效。",
    hard: "加快节奏或提高目标，从下一局生效。",
  })[options.gameDifficulty];
  gameHint.textContent = count ? "关闭正在玩的游戏会退出本局，已有纪录保留。" :
    "小游戏已全部隐藏，仍可摸头、投喂和撒娇。";
  for (const select of visitPaces) select.value = options[select.id];
  for (const input of visitSwitches) input.checked = options[input.id];
  document.getElementById("visitOptions").hidden = visitModeEl.value === "off";
}

const pct = (value) => Math.round(Number(value || 0) * 100) + "%";

function paint(settings) {
  if (!settings) return;
  alwaysOnTopEl.checked = Boolean(settings.alwaysOnTop);
  walkModeEl.checked = Boolean(settings.walkMode);
  visitModeEl.value = settings.visitMode || "come";
  paintPlay(settings);
  versionEl.textContent = settings.version ? "v" + settings.version : "";
  buildEl.textContent = settings.rendererBuild ? "· " + settings.rendererBuild : "· 旧版渲染层";
  keyHintEl.textContent = settings.hasApiKey
    ? "已经存过 Key 了，留空再保存就不会改。"
    : "填入 DeepSeek 的 API Key 后就能和塔菲聊天。";
  apiKeyEl.placeholder = settings.hasApiKey ? "已保存，留空则不修改" : "sk-...";

  installUpdateEl.disabled = !settings.updateDownloaded;
  if (!settings.canCheckUpdate) {
    updateHintEl.textContent = "这版还没有配置更新源，等作者发布新版本就行。";
    checkUpdateEl.disabled = true;
    installUpdateEl.disabled = true;
  } else if (settings.updateDownloaded) {
    updateHintEl.textContent = "新版本 v" + (settings.updateVersion || "") + " 已下载，可以安装。";
  }

  gazeEl.checked = settings.gaze !== false;
  autoStartEl.checked = Boolean(settings.autoStart);
  if (Number.isFinite(settings.scaleMin)) scaleEl.min = String(settings.scaleMin);
  if (Number.isFinite(settings.scaleMax)) scaleEl.max = String(settings.scaleMax);
  if (Number.isFinite(settings.scale)) {
    scaleEl.value = String(settings.scale);
    scaleValueEl.textContent = pct(settings.scale);
  }
  if (Number.isFinite(settings.opacity)) {
    opacityEl.value = String(settings.opacity);
    opacityValueEl.textContent = pct(settings.opacity);
  }
  soundMutedEl.checked = Boolean(settings.soundMuted);
  soundVoiceEl.checked = settings.soundVoice !== false;
  if (Number.isFinite(settings.soundVolume)) {
    soundVolumeEl.value = String(settings.soundVolume);
    soundVolumeValueEl.textContent = pct(settings.soundVolume);
  }
  if (settings.agentPort) {
    const payload = JSON.stringify({ state: "coding" });
    agentCurlEl.textContent =
      'curl -X POST http://127.0.0.1:' + settings.agentPort + '/status \\\n' +
      '  -H "x-pet-token: ' + settings.agentToken + '" \\\n' +
      '  -H "content-type: application/json" \\\n' +
      "  -d '" + payload + "'";
    agentHintEl.textContent = "状态可选：thinking / coding / running / waiting / error / done / idle，也可以带 text 自定义台词。";
  } else {
    agentCurlEl.textContent = "（接口没起来，可能端口都被占用了）";
  }

  sizesEl.innerHTML = "";
  SIZE_LABELS.forEach((label, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    if (i === settings.sizeIndex) btn.classList.add("active");
    btn.addEventListener("click", async () => {
      const next = await window.pet.setSettings({ sizeIndex: i });
      paint(next);
    });
    sizesEl.appendChild(btn);
  });
}

alwaysOnTopEl.addEventListener("change", async () => {
  const next = await window.pet.setSettings({ alwaysOnTop: alwaysOnTopEl.checked });
  paint(next);
});

walkModeEl.addEventListener("change", async () => {
  const next = await window.pet.setSettings({ walkMode: walkModeEl.checked });
  paint(next);
});

visitModeEl.onchange = () => savePlay({ visitMode: visitModeEl.value });
document.getElementById("tryHug").onclick = () => window.pet.petCommand("ask-hug");
document.getElementById("tryPat").onclick = () => window.pet.petCommand("ask-pat");
document.getElementById("tryFish").onclick = () => window.pet.petCommand("ask-fish");
document.getElementById("tryRubEyes").onclick = () => window.pet.studioPlayAction("rubEyes");

gazeEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ gaze: gazeEl.checked }));
});

autoStartEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ autoStart: autoStartEl.checked }));
});

soundMutedEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ soundMuted: soundMutedEl.checked }));
});

soundVoiceEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ soundVoice: soundVoiceEl.checked }));
});

// 滑条：拖动时只更新数字（别每帧写一次设置文件），松手才落盘
scaleEl.addEventListener("input", () => {
  scaleValueEl.textContent = pct(scaleEl.value);
});
scaleEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ scale: Number(scaleEl.value) }));
});

opacityEl.addEventListener("input", () => {
  opacityValueEl.textContent = pct(opacityEl.value);
});
opacityEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ opacity: Number(opacityEl.value) }));
});

soundVolumeEl.addEventListener("input", () => {
  soundVolumeValueEl.textContent = pct(soundVolumeEl.value);
});
soundVolumeEl.addEventListener("change", async () => {
  paint(await window.pet.setSettings({ soundVolume: Number(soundVolumeEl.value) }));
});

copyAgentEl.addEventListener("click", async () => {
  const text = agentCurlEl.textContent || "";
  try {
    await navigator.clipboard.writeText(text);
    agentHintEl.textContent = "curl 已复制喵，粘到终端里改一下 state 就行。";
  } catch {
    agentHintEl.textContent = "复制失败，手动选中上面那段吧。";
  }
});

saveKeyEl.addEventListener("click", async () => {
  const key = apiKeyEl.value.trim();
  if (!key) {
    keyHintEl.textContent = "没有填写新的 Key 喵。";
    return;
  }
  const next = await window.pet.setSettings({ apiKey: key });
  apiKeyEl.value = "";
  paint(next);
  keyHintEl.textContent = "Key 已保存喵。";
});

document.getElementById("play").addEventListener("click", () => window.pet.openStudio("play"));
actionsEl.addEventListener("click", () => window.pet.openStudio("actions"));
outfitsEl.addEventListener("click", () => window.pet.openStudio("outfits"));

checkUpdateEl.addEventListener("click", async () => {
  updateHintEl.textContent = "正在检查更新喵…";
  const res = await window.pet.checkUpdate();
  if (res && res.error === "no-feed") updateHintEl.textContent = "更新源还没配置喵。";
});

installUpdateEl.addEventListener("click", () => {
  window.pet.installUpdate();
});

window.pet.onUpdate("update-available", (v) => {
  updateHintEl.textContent = "发现新版本 v" + v + "，正在下载喵…";
});
window.pet.onUpdate("update-progress", (p) => {
  updateHintEl.textContent = "正在下载更新 " + p + "% 喵…";
});
window.pet.onUpdate("update-downloaded", (v) => {
  updateHintEl.textContent = "新版本 v" + v + " 已下载，可以安装。";
  installUpdateEl.disabled = false;
});
window.pet.onUpdate("update-none", () => {
  updateHintEl.textContent = "已经是最新版喵。";
});
window.pet.onUpdate("update-error", () => {
  updateHintEl.textContent = "检查更新失败喵，稍后再试？";
});

window.pet.onSettings((settings) => paint(settings));

window.pet.getSettings().then(settings => {
  paint(settings);
  if (location.hash === "#playOptions") focusPlay();
}).catch((err) => {
  keyHintEl.textContent = "设置读不出来喵。";
  console.error(err);
});
