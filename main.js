const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, dialog, session } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const { spawn } = require("child_process");
const { autoUpdater } = require("electron-updater");
const { advanceWithinWorkArea, approachDistance, seatY } = require("./window-motion.cjs");
const { powerMonitor } = require("electron");
const visitModes = ["come", "stay", "off"];
const { playOptions, playPatch } = require("./renderer/play-options.mjs");

// ---------- 打包后没有控制台 ----------
// 打包版被带管道的父进程启动（批处理窗口关闭、外部工具接管输出）后，stdout 会变成断开的管道，
// 任何 console 写入都会抛 EPIPE 直接打挂主进程（electron-updater 检查更新时就会 console.info）。
// 这里把输出兜住：吞掉流的 error，并给 console 加一层 try/catch。
if (app.isPackaged) {
  for (const stream of [process.stdout, process.stderr]) {
    if (stream && typeof stream.on === "function") stream.on("error", () => {});
  }
  for (const level of ["log", "info", "warn", "error", "debug", "trace"]) {
    const original = typeof console[level] === "function" ? console[level].bind(console) : null;
    if (!original) continue;
    console[level] = (...args) => {
      try {
        original(...args);
      } catch {
        /* stdout 断了就静默丢弃 */
      }
    };
  }
}

// ---------- 自动更新配置 ----------
// 默认从 GitHub Releases 拉取更新（latest.yml + 安装包）。
// 设置环境变量 TAFFY_UPDATE_URL 可改用自定义 generic 源；TAFFY_UPDATE=0 关闭自动更新。
const GITHUB_UPDATE = { owner: "Tangguomvp", repo: "taffy-desktop-pet" };
const UPDATE_FEED_URL = process.env.TAFFY_UPDATE_URL || "";

// 国内直连 GitHub 经常被重置或慢到离谱，所以准备一组镜像源：
// 第 0 个是官方 GitHub，之后依次是 Gitee 上托管的 latest.yml（里面的下载地址走加速镜像）。
// 任何一个源检查或下载失败，就自动换下一个重试。
const UPDATE_MIRRORS = [
  {
    id: "ghfast",
    name: "镜像 ghfast.top",
    url: "https://gitee.com/tangguotang/eternal-nest-taffy-pet-table/raw/master/updates/mirror/ghfast",
  },
  {
    id: "ghproxy",
    name: "镜像 gh-proxy.com",
    url: "https://gitee.com/tangguotang/eternal-nest-taffy-pet-table/raw/master/updates/mirror/ghproxy",
  },
];
// 候选源：0 = 官方 GitHub；1..n = 镜像（Gitee 上托管的 latest.yml，下载地址带加速前缀）。
// 每个源还有两种走法：「系统代理」和「强制直连」。同一个源两条路能差几十倍 ——
// 国内镜像被系统代理绕出国只剩 0.4MB/s，直连能到 8MB/s；而官方 GitHub 直连是断的，走代理才有 12MB/s。
// 所以启动时对 源 × 走法 各实测 4MB，谁快先用谁，失败顺延；结果缓存 12 小时。
const FEED_CACHE_KEY = "updateFeedPlan";
const FEED_CACHE_AT = "updateFeedAt";
const FEED_CACHE_MS = 12 * 60 * 60 * 1000;
const MIRROR_BASE = "https://gitee.com/tangguotang/eternal-nest-taffy-pet-table/raw/master/updates";
// electron-updater 内部就是拿 session.fromPartition("electron-updater") 发请求，
// 所以改这个 session 的代理设置，就等于改更新走哪条线路。
const UPDATER_PARTITION = "electron-updater";
// 测速用独立的 session（不能和更新用的混），这样两种走法可以同时测、互不干扰
const PROBE_PARTITION = { system: "taffy-update-probe-system", direct: "taffy-update-probe-direct" };
const PROBE_BYTES = 12 * 1024 * 1024;
const PROBE_CAP_MS = 5000;
const PROBE_WARMUP_MS = 800;
const MODE_LABEL = { system: "系统代理", direct: "直连" };
const MODES = ["system", "direct"];

const feedIdByValue = (value) => (value === 0 ? "github" : UPDATE_MIRRORS[value - 1].id);
const feedNameByValue = (value) => (value === 0 ? "github" : UPDATE_MIRRORS[value - 1].name);
const feedUrlByValue = (value) => (value === 0 ? UPDATE_FEED_URL || null : UPDATE_MIRRORS[value - 1].url);
const allFeedValues = () => (UPDATE_FEED_URL ? [0] : [0, ...UPDATE_MIRRORS.map((_, index) => index + 1)]);
const feedValueById = (id) => {
  if (id === "github") return 0;
  const index = UPDATE_MIRRORS.findIndex((item) => item.id === id);
  return index >= 0 ? index + 1 : -1;
};

let feedPlan = allFeedValues().map((value) => ({ value, mode: "system" }));
let feedPos = 0;
let activeMode = "";

function planLabel(index = feedPos) {
  const item = feedPlan[index];
  if (!item) return "unknown";
  return feedNameByValue(item.value) + "/" + (MODE_LABEL[item.mode] || item.mode);
}

function updaterSession() {
  return session.fromPartition(UPDATER_PARTITION, { cache: false });
}

// 切换更新线路：direct = 不走系统代理，system = 跟随系统代理
async function useMode(mode) {
  const ses = updaterSession();
  if (activeMode === mode) return ses;
  try {
    await ses.setProxy(mode === "direct" ? { mode: "direct" } : { mode: "system" });
  } catch (err) {
    logUpdate("warn", "setProxy failed", mode, String((err && err.message) || err));
  }
  activeMode = mode;
  let resolved = "";
  try {
    resolved = await ses.resolveProxy("https://github.com/");
  } catch {}
  logUpdate("info", "proxy", MODE_LABEL[mode] || mode, resolved);
  return ses;
}

async function applyFeed(position = feedPos) {
  feedPos = Math.max(0, Math.min(feedPlan.length - 1, position));
  const { value, mode } = feedPlan[feedPos];
  await useMode(mode);
  const url = feedUrlByValue(value);
  if (value === 0 && !url) {
    autoUpdater.setFeedURL({ provider: "github", ...GITHUB_UPDATE });
  } else {
    autoUpdater.setFeedURL({ provider: "generic", url, useMultipleRangeRequest: true });
  }
  logUpdate("info", "feed", feedPos, feedNameByValue(value), MODE_LABEL[mode] || mode, url || "github-provider");
}

// 单个探测请求不论卡在哪一步，最多等这么久；超时一律按 0 分处理，
// 免得某个源（尤其是某些代理/镜像）不回应时把整个排序卡死。
const PROBE_TIMEOUT_MS = PROBE_CAP_MS + 5000;
const PROBE_TOTAL_MS = 45000;

function withTimeout(promise, ms, fallback) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const probeSessions = new Map();

// 测速专用 session：按走法各一个，同一个走法里反复重用
function probeSession(mode) {
  if (!probeSessions.has(mode)) {
    const ses = session.fromPartition(PROBE_PARTITION[mode], { cache: false });
    probeSessions.set(
      mode,
      ses.setProxy(mode === "direct" ? { mode: "direct" } : { mode: "system" }).then(() => ses)
    );
  }
  return probeSessions.get(mode);
}

// 实测「一个源 × 一种走法」的持续下载速度（B/s）：丢掉开头 0.8s 的慢启动，
// 用后面的稳态窗口算速度，这样 CDN/镜像的冷启动不会被误判成慢。测不到就返回 0。
async function measureFeed(value, mode, ses, sizeHint) {
  const label = feedNameByValue(value) + "/" + (MODE_LABEL[mode] || mode);
  const docUrl = value === 0 ? MIRROR_BASE + "/latest.yml" : feedUrlByValue(value) + "/latest.yml";
  let fileUrl = "";
  let size = sizeHint || 0;
  try {
    const res = await ses.fetch(docUrl, { signal: AbortSignal.timeout(6000) });
    const text = await res.text();
    const match = text.match(/^\s*-\s*url:\s*(\S+)/m) || text.match(/^url:\s*(\S+)/m);
    fileUrl = match ? match[1] : "";
    const sizeMatch = text.match(/^\s*size:\s*(\d+)/m);
    if (sizeMatch) size = Number(sizeMatch[1]) || size;
  } catch (err) {
    logUpdate("warn", "probe doc failed", label, String((err && err.message) || err));
  }
  if (!fileUrl) return 0;
  const limit = size > 0 ? Math.min(PROBE_BYTES, size) : PROBE_BYTES;
  const startedAt = Date.now();
  let received = 0;
  let warmBytes = -1;
  let warmAt = 0;
  let status = 0;
  const controller = new AbortController();
  const killer = setTimeout(() => controller.abort(), PROBE_CAP_MS + 4000);
  try {
    const res = await ses.fetch(fileUrl, {
      headers: { Range: "bytes=0-" + (limit - 1) },
      signal: controller.signal,
    });
    status = res.status;
    if (res.ok || res.status === 206) {
      for await (const chunk of res.body) {
        received += chunk.length;
        const elapsed = Date.now() - startedAt;
        if (warmBytes < 0 && elapsed >= PROBE_WARMUP_MS) {
          warmBytes = received;
          warmAt = elapsed;
        }
        if (received >= limit || elapsed > PROBE_CAP_MS) break;
      }
    }
  } catch {}
  clearTimeout(killer);
  try {
    controller.abort();
  } catch {}
  const totalMs = Math.max(200, Date.now() - startedAt);
  let bytesPerSecond;
  if (warmBytes >= 0 && totalMs - warmAt >= 400) {
    bytesPerSecond = (received - warmBytes) / ((totalMs - warmAt) / 1000);
  } else {
    bytesPerSecond = received / (totalMs / 1000);
  }
  logUpdate(
    "info",
    "probe",
    label,
    Math.round(bytesPerSecond / 1024) + "KB/s",
    "稳态 " + Math.round(((received - Math.max(warmBytes, 0)) / 1024)) + "KB",
    "总 " + Math.round(received / 1024) + "KB",
    Math.round(totalMs) + "ms",
    "status=" + status
  );
  return bytesPerSecond;
}

function cachedPlan(entry) {
  const id = typeof entry === "string" ? entry : entry && entry.id;
  const value = feedValueById(id);
  if (value < 0) return null;
  return { value, mode: entry && entry.mode === "direct" ? "direct" : "system" };
}

async function prepareUpdateFeeds() {
  if (UPDATE_FEED_URL) {
    feedPlan = [{ value: 0, mode: "system" }];
    await applyFeed(0);
    return;
  }
  // 1) 12 小时内测过就直接用缓存（缓存里带每个源该走哪条路）
  try {
    const cached = loadSettings();
    const saved = Array.isArray(cached[FEED_CACHE_KEY]) ? cached[FEED_CACHE_KEY] : null;
    const savedAt = Number(cached[FEED_CACHE_AT] || 0);
    if (saved && saved.length && Date.now() - savedAt < FEED_CACHE_MS) {
      const plan = saved.map(cachedPlan).filter(Boolean);
      if (plan.length === allFeedValues().length) {
        feedPlan = plan;
        await applyFeed(0);
        logUpdate("info", "feed plan (cache)", feedPlan.map((_, index) => planLabel(index)).join(" > "));
        return;
      }
    }
  } catch {}
  // 2) 实测排序：先测「系统代理」那一遍，再测「直连」那一遍。
  //    整个 session 同一时刻只能有一种走法，所以分两遍；同一遍里的源并行测，
  //    它们的相对快慢仍然可比，而跨走法比较的是同一个源的两种走法。
  const values = allFeedValues();
  let systemProxy = "";
  try {
    const ses = await useMode("system");
    systemProxy = String((await ses.resolveProxy("https://github.com/")) || "");
  } catch {}
  const hasProxy = /PROXY|SOCKS|PAC|HTTPS/i.test(systemProxy);
  const modes = hasProxy ? MODES.slice() : ["system"];
  if (!hasProxy) logUpdate("info", "probe", "系统没设代理，直连和代理等价，只测一遍");
  // 逐个源测：源之间顺序跑（否则互相抢带宽，测出来都是平均值而不是真实速度）；
  // 同一个源的两种走法同时测，比较才公平。
  const rates = new Map();
  const deadline = Date.now() + PROBE_TOTAL_MS;
  for (const value of values) {
    if (Date.now() > deadline) {
      logUpdate("warn", "probe", "整体超时，剩下的源按 0 分处理");
      break;
    }
    const measured = await Promise.all(
      modes.map(async (mode) => ({
        mode,
        rate: await withTimeout(measureFeed(value, mode, await probeSession(mode)), PROBE_TIMEOUT_MS, 0),
      }))
    );
    for (const item of measured) rates.set(value + ":" + item.mode, item.rate);
  }
  // 3) 每个源取更快的那条路，再按速度排序；差不多快就优先官方源，避免长期依赖镜像
  const ranked = values
    .map((value) => {
      let mode = "system";
      let rate = -1;
      for (const candidate of modes) {
        const measured = rates.get(value + ":" + candidate) || 0;
        if (measured > rate) {
          rate = measured;
          mode = candidate;
        }
      }
      return { value, mode, rate: Math.max(0, rate) };
    })
    .sort((a, b) => b.rate - a.rate);
  const topRate = ranked.length ? ranked[0].rate : 0;
  let ordered = ranked;
  const github = ranked.find((item) => item.value === 0);
  if (github && topRate > 0 && github.rate >= topRate * 0.6 && ranked[0].value !== 0) {
    ordered = [github, ...ranked.filter((item) => item.value !== 0)];
  }
  if (topRate <= 0) {
    // 一个都测不通：退回「全部走系统代理」的默认顺序，交给失败重试逻辑
    ordered = values.map((value) => ({ value, mode: "system", rate: 0 }));
    logUpdate("warn", "probe", "所有源都测不通，用默认顺序");
  }
  feedPlan = ordered.map(({ value, mode }) => ({ value, mode }));
  await applyFeed(0);
  logUpdate("info", "feed plan", feedPlan.map((_, index) => planLabel(index)).join(" > "));
  try {
    saveSettings({
      [FEED_CACHE_KEY]: feedPlan.map((item) => ({ id: feedIdByValue(item.value), mode: item.mode })),
      [FEED_CACHE_AT]: Date.now(),
    });
  } catch {}
}
// TAFFY_UPDATE=1 可以在开发模式下强制打开自动更新（只用于本地验证测速/更新流程）；
// TAFFY_UPDATE=0 关闭自动更新。打包版默认开启。
const useAutoUpdate = process.env.TAFFY_UPDATE === "0" ? false : app.isPackaged || process.env.TAFFY_UPDATE === "1";
let updateDownloaded = false;
let updateAvailableVersion = "";

function sendToRenderer(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(channel, data);
  if (channel === "settings-changed" && studioWins.play && !studioWins.play.isDestroyed()) {
    studioWins.play.webContents.send(channel, data);
  }
}

// 更新过程写到 userData/update.log：排查"检查更新失败/装了没反应"时看这个文件
function updateLogPath() {
  return path.join(app.getPath("userData"), "update.log");
}
function logUpdate(level, ...args) {
  const text = args
    .map((value) => {
      if (value instanceof Error) return value.message;
      if (typeof value === "string") return value;
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    })
    .join(" ");
  try {
    fs.appendFileSync(updateLogPath(), "[" + new Date().toISOString() + "] " + level + " " + text + "\n");
  } catch {}
}

if (useAutoUpdate) {
  logUpdate("info", "startup", "version=" + app.getVersion(), "feeds=" + allFeedValues().map(feedNameByValue).join("/"));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // 开发模式下 electron-updater 默认不干活，本地验证测速/更新流程时用 TAFFY_UPDATE=1 打开
  if (!app.isPackaged && process.env.TAFFY_UPDATE === "1") autoUpdater.forceDevUpdateConfig = true;
  // 打包版里 console 可能写到已经断开的管道（EPIPE 会崩主进程），
  // 所以把 electron-updater 的日志改写到文件：既能排查问题又不会碰 stdout。
  autoUpdater.logger = {
    info: (...args) => logUpdate("info", ...args),
    warn: (...args) => logUpdate("warn", ...args),
    error: (...args) => logUpdate("error", ...args),
    debug: (...args) => logUpdate("debug", ...args),
  };

  autoUpdater.on("update-available", (info) => {
    updateAvailableVersion = info.version;
    logUpdate("info", "update-available", info.version);
    sendToRenderer("update-available", info.version);
  });
  autoUpdater.on("update-not-available", (info) => {
    logUpdate("info", "update-not-available", (info && info.version) || "");
    sendToRenderer("update-none");
  });
  autoUpdater.on("download-progress", (p) => {
    if (p) {
      logUpdate(
        "info",
        "progress",
        Math.round(p.percent) + "%",
        Math.round((p.transferred || 0) / 1048576) + "MB/" + Math.round((p.total || 0) / 1048576) + "MB"
      );
    }
    sendToRenderer("update-progress", Math.round(p.percent));
  });
  autoUpdater.on("update-downloaded", (info) => {
    updateDownloaded = true;
    logUpdate("info", "update-downloaded", info.version, info.downloadedFile || "");
    sendToRenderer("update-downloaded", info.version);
  });
  autoUpdater.on("error", (err) => {
    const message = String((err && err.message) || err);
    logUpdate("error", "updater", planLabel(), message);
    // 还有别的源没试过、并且还没下完 → 换下一个源（连带它该走的线路）再试，先别打扰用户
    if (!updateDownloaded && feedPos + 1 < feedPlan.length) {
      (async () => {
        await applyFeed(feedPos + 1);
        logUpdate("warn", "retry with", planLabel(), message);
        setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 800);
      })().catch(() => {});
      return;
    }
    sendToRenderer("update-error", message);
  });

  // 测速要用 session（app ready 之后才允许创建），所以整段挂到 whenReady 上再跑。
  // 测速排序和启动延迟并行，谁慢等谁；有缓存时几乎是立刻检查。
  app.whenReady().then(() => {
    const prepared = prepareUpdateFeeds().catch((err) => {
      logUpdate("warn", "prepare feeds failed", String((err && err.message) || err));
    });
    Promise.all([prepared, new Promise((resolve) => setTimeout(resolve, 8000))]).then(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    });
  });
}
// 查找 setToolWin.exe：兼容开发模式 / 打包目录 / portable 解压布局
function findToolWinExe() {
  const candidates = [
    path.join(process.resourcesPath, "setToolWin.exe"),
    path.join(__dirname, "setToolWin.exe"),
    path.join(path.dirname(process.execPath), "resources", "setToolWin.exe"),
    path.join(path.dirname(process.execPath), "setToolWin.exe"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

app.commandLine.appendSwitch("enable-transparent-visuals");

// 打包版使用独立配置目录，避免与开发版/他人实例冲突
if (app.isPackaged) {
  app.setPath("userData", path.join(app.getPath("appData"), "TaffyDeskPet"));
}

let win = null;
let loaderWindow = null;
let settingsWin = null;
require("./renderer/quick-menu-main.cjs").setupQuickMenu({
  getPetWindow: () => win,
  onScale(step) {
    applyPetScale(currentScale() + step);
    const settings = collectSettings();
    sendToRenderer("settings-changed", settings);
    return { scale:settings.scale, canShrink:settings.scale > SCALE_MIN, canGrow:settings.scale < SCALE_MAX };
  },
  onSelect(id) {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
    if (id === "chat" || id === "day-draw") win.focus();
    win.webContents.send("tray-command", { cmd:"quick-select", id });
  },
});
const studioWins = { actions: null, outfits: null, play: null };
let tray = null;
let alwaysOnTop = true;
const PET_SIZE_STEPS = [
  [200, 310],
  [280, 430],
  [360, 560],
  [460, 720],
];
const FOOT_DOCK_HEIGHT = 52;
let footDock = { open: false, height: 0 };
let seatedHome = null;
let seatTimer = null;
let docking = false;

function releaseSeat(restore = false) {
  clearInterval(seatTimer);
  seatTimer = null;
  const home = seatedHome;
  seatedHome = null;
  if (restore && home !== null && win && !win.isDestroyed()) win.setPosition(win.getPosition()[0], home);
}

// 坐下是临时停靠。平滑落到工作区下沿，起身回到原来的高度，用户拖动随时接管。
ipcMain.on("seat-dock", (event, active) => {
  if (!win || win.isDestroyed() || win.webContents !== event.sender || footDock.open) return;
  slideSeat(active);
});

function slideSeat(active) {
  if (!active && seatedHome === null) return;
  docking = active;
  clearInterval(seatTimer);
  const bounds = win.getBounds();
  seatedHome ??= bounds.y;
  const target = active ? seatY(bounds, screen.getDisplayMatching(bounds).workArea) : seatedHome;
  const start = Date.now();
  const duration = Math.min(820, 380 + Math.abs(target - bounds.y) * .7);
  seatTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return releaseSeat();
    const p = Math.min(1, Math.max(0, (Date.now() - start) / duration));
    const y = Math.round(bounds.y + (target - bounds.y) * p * p * (3 - 2 * p));
    const [cx, cy] = win.getPosition();
    if (cy !== y) win.setPosition(cx, y);
    if (p >= 1) {
      clearInterval(seatTimer);
      seatTimer = null;
      if (!active) seatedHome = null;
    }
  }, 16);
}

function setWindowBoundsSafe(x, y, width, height) {
  if (!win || win.isDestroyed()) return;
  const prevResizable = win.isResizable();
  if (!prevResizable) win.setResizable(true);
  win.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(Math.max(1, width)),
    height: Math.round(Math.max(1, height)),
  });
  win.setResizable(prevResizable);
  applyToolWindow();
}

const settingsPath = path.join(app.getPath("userData"), "pet-settings.json");

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  } catch {
    return {};
  }
}

function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2));
}

function defaultBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = 360;
  const height = 560;
  return {
    x: area.x + area.width - width - 24,
    y: area.y + area.height - height - 8,
    width,
    height,
  };
}

// 给窗口加 WS_EX_TOOLWINDOW：隐藏任务栏 / Alt+Tab / 任务视图 / 贴靠布局
// 附带 SWP_FRAMECHANGED：清除 DWM 残留标题栏（防抖，120ms 内最多执行一次）
let toolWinPending = false;
function applyToolWindow() {
  if (!win || win.isDestroyed() || toolWinPending) return;
  toolWinPending = true;
  setTimeout(() => {
    toolWinPending = false;
    try {
      if (loaderWindow?.moving) return;
      const exe = findToolWinExe();
      if (!exe) return;
      const hwnd = win.getNativeWindowHandle().readBigUInt64LE(0).toString();
      const child = spawn(exe, [hwnd], { stdio: "ignore", windowsHide: true });
      // 异步错误（如 ENOENT）不会抛成 Uncaught Exception 导致崩溃
      child.on("error", () => {});
    } catch {}
  }, 120);
}

function createWindow() {
  const saved = loadSettings();
  if (typeof saved.alwaysOnTop === "boolean") alwaysOnTop = saved.alwaysOnTop;
  const fallback = defaultBounds();
  const width = saved.width || fallback.width;
  const height = saved.height || fallback.height;
  let x = saved.x ?? fallback.x;
  let y = saved.y ?? fallback.y;

  // 按卡片中心判断位置，副屏可能在主屏左侧或上方。
  const cx = x + width / 2, cy = y + height * .46;
  const visible = screen.getAllDisplays().some(({workArea:a}) =>
    cx >= a.x && cx < a.x + a.width && cy >= a.y && cy < a.y + a.height);
  if (!visible) {
    x = fallback.x;
    y = fallback.y;
  }

  win = new BrowserWindow({
    x,
    y,
    width,
    height,
    title: "",
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    roundedCorners: false,
    thickFrame: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop,
    show: false,
    focusable: true,
    autoHideMenuBar: true,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: false,
    },
  });

  win.setMenu(null);
  win.setAlwaysOnTop(true, "screen-saver");
  win.setBackgroundColor("#00000000");
  win.setMenuBarVisibility(false);
  loaderWindow = require("./renderer/loader-window.cjs").attachLoader(win);
  win.loadFile(path.join(__dirname, "renderer", "index.html"));

  win.once("ready-to-show", () => {
    win.showInactive();
    win.setSkipTaskbar(false);
    win.setSkipTaskbar(true);
    applyToolWindow();
  });

  // 窗口尺寸变化可能触发 DWM 残留标题栏，缩放后立即清除（无需等周期）
  win.on("resize", () => applyToolWindow());
  win.once("closed", () => releaseSeat());
  win.webContents.on("did-start-loading", () => releaseSeat(true));

  // 周期加固（1.5s）：防止其他操作触发残留标题栏/样式重置
  setInterval(() => {
    if (win && !win.isDestroyed() && !loaderWindow.moving) {
      win.setSkipTaskbar(false);
      win.setSkipTaskbar(true);
      applyToolWindow();
    }
  }, 1500);

  // 位置保存防抖：拖动期间 setPosition 高频触发 move，直接写磁盘会卡顿
  let moveSaveTimer = null;
  win.on("move", () => {
    if (!win || seatedHome !== null) return;
    const [nx, ny] = win.getPosition();
    if (moveSaveTimer) clearTimeout(moveSaveTimer);
    moveSaveTimer = setTimeout(() => saveSettings({ x: nx, y: ny }), 400);
  });

}

function petSizeIndex(width) {
  let best = 2;
  let dist = Infinity;
  PET_SIZE_STEPS.forEach(([sw], i) => {
    const d = Math.abs(sw - width);
    if (d < dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

function applyPetSize(width, height) {
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  const [cw, ch] = win.getSize();
  if (seatedHome !== null) seatedHome += ch - height;
  const prevResizable = win.isResizable();
  if (!prevResizable) win.setResizable(true);
  win.setSize(width, height);
  win.setResizable(prevResizable);
  // 靠左、靠上放大时保留可见区域，尊重原先手动拖出屏幕的部分。
  const area = screen.getDisplayMatching({ x, y, width:cw, height:ch }).workArea;
  const nx = Math.max(Math.min(x, area.x), x + cw - width);
  const ny = Math.max(Math.min(y, area.y), y + ch - height);
  win.setPosition(Math.round(nx), Math.round(ny));
  if (seatedHome !== null) {
    saveSettings({ width, height, x:win.getPosition()[0], y:seatedHome });
    slideSeat(docking);
  } else saveSettings({ width, height });
  applyToolWindow();
}

function collectSettings() {
  const saved = loadSettings();
  let width = saved.width || 360;
  let height = saved.height || 560;
  if (win && !win.isDestroyed()) {
    const size = win.getSize();
    width = size[0];
    height = footDock.open ? Math.max(1, size[1] - footDock.height) : size[1];
  }
  return {
    alwaysOnTop,
    walkMode: Boolean(saved.walkMode),
    walkModeSaved: Object.prototype.hasOwnProperty.call(saved, "walkMode"),
    visitMode: visitModes.includes(saved.visitMode) ? saved.visitMode : "come",
    ...playOptions(saved),
    hasApiKey: Boolean((process.env.DEEPSEEK_API_KEY || saved.deepseekKey || "").trim()),
    sizeIndex: petSizeIndex(width),
    width,
    height,
    scale: currentScale(),
    scaleMin: SCALE_MIN,
    scaleMax: SCALE_MAX,
    opacity: clampOpacity(saved.opacity == null ? 1 : saved.opacity),
    soundVolume: clampVolume(saved.soundVolume == null ? 0.7 : saved.soundVolume),
    soundMuted: Boolean(saved.soundMuted),
    soundVoice: saved.soundVoice !== false,
    gaze: saved.gaze !== false,
    autoStart: Boolean(saved.autoStart),
    // 和 renderer/pet.js 的 BUILD_STAMP 保持一致：改渲染层逻辑时两边一起改。
    // 作用是让你能在运行中的实例里确认"我是哪个版本的代码"。
    rendererBuild: "loader-drag",
    agentPort,
    agentToken: agentToken(),
    version: app.getVersion(),
    canCheckUpdate: useAutoUpdate,
    updateDownloaded,
    updateVersion: updateAvailableVersion,
  };
}

function openSettingsWindow(section) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    if (["play", "companion", "day"].includes(section)) settingsWin.webContents.send("focus-play-settings", section);
    return;
  }
  const iconFile = path.join(__dirname, "icon.png");
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  settingsWin = new BrowserWindow({
    width: Math.min(840, workArea.width - 32),
    height: Math.min(800, workArea.height - 40),
    backgroundColor: "#fffaf8",
    title: "设置 · 永雏塔菲桌宠",
    show: false,
    resizable: true,
    minWidth: 400,
    minHeight: 520,
    minimizable: true,
    maximizable: true,
    skipTaskbar: false,
    autoHideMenuBar: true,
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, "renderer", "settings.html"),
    ["play", "companion", "day"].includes(section) ? { hash: section + "Options" } : {});
  settingsWin.once("ready-to-show", () => settingsWin.show());
  settingsWin.on("closed", () => {
    settingsWin = null;
  });
}

function openStudioWindow(mode) {
  const playing = mode === "play";
  const key = playing ? "play" : mode === "outfits" ? "outfits" : "actions";
  const existing = studioWins[key];
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    return;
  }
  const iconFile = path.join(__dirname, "icon.png");
  const studio = new BrowserWindow({
    width: playing ? 990 : 860,
    height: playing ? 708 : 640,
    title: playing ? "小菲游乐屋 · 永雏塔菲桌宠" : key === "outfits" ? "换装预览 · 永雏塔菲桌宠" : "动作预览 · 永雏塔菲桌宠",
    show: false,
    resizable: true,
    minWidth: playing ? 864 : 720,
    minHeight: playing ? 610 : 520,
    skipTaskbar: false,
    autoHideMenuBar: true,
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: false,
    },
  });
  studio.setMenu(null);
  studio.loadFile(path.join(__dirname, "renderer", playing ? "play.html" : "studio.html"), { query: { mode: key } });
  studio.once("ready-to-show", () => studio.show());
  studio.on("closed", () => {
    studioWins[key] = null;
  });
  studioWins[key] = studio;
}

function createTray() {
  const iconFile = path.join(__dirname, "renderer", "tray.png");
  const image = fs.existsSync(iconFile)
    ? nativeImage.createFromPath(iconFile)
    : nativeImage.createFromDataURL(
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAPElEQVRYR+3XsQ0AIAwDQfbfGVs6RIoU7gqw5J4ZAAAAAAAAAAAAwL8zN5mZqaqqZqaqZgYAAAAAAAAAAMAvXgMABQABF3nEXgAAAABJRU5ErkJggg=="
      );
  tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip("永雏塔菲桌宠");
  const trayMenu = Menu.buildFromTemplate([
      { label: "陪小菲玩", click: () => openStudioWindow("play") },
      { label: "设置", click: () => openSettingsWindow() },
      { type: "separator" },
      { label: "退出", click: () => app.quit() },
      { label: `v${app.getVersion()}`, enabled: false },
    ]);
  tray.setContextMenu(trayMenu);
  tray.on("click", () => win?.showInactive());
}

function createTraySafe() {
  try {
    createTray();
  } catch (err) {
    console.error("tray create error", err);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (win) {
      const wantReload = !app.isPackaged && Array.isArray(argv) && argv.includes("--reload-source");
      if (wantReload && !win.webContents.isDestroyed()) {
        win.webContents.reloadIgnoringCache();
      }
      win.showInactive();
      win.setAlwaysOnTop(true, "screen-saver");
    }
  });

  app.whenReady().then(() => {
    setTimeout(() => {
      createWindow();
      createTraySafe();
      startCompanionFeatures();
    }, 400);
  });
}

app.on("window-all-closed", () => app.quit());

ipcMain.on("ignore-mouse", (_event, ignore) => {
  if (!win || win.isDestroyed() || loaderWindow?.loading) return;
  win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on("move-by", (_event, dx, dy) => {
  if (!win || win.isDestroyed() || (!dx && !dy)) return;
  if (seatedHome !== null) releaseSeat();
  const [x, y] = win.getPosition();
  win.setPosition(Math.round(x + dx), Math.round(y + dy));
});

ipcMain.handle("visit-plan", (event, move, preview) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents || !win.isVisible() || win.isMinimized()) return null;
  if (!preview && (powerMonitor.getSystemIdleTime() >= 180 ||
      [settingsWin, ...Object.values(studioWins)].some(w => w && !w.isDestroyed() && w.isFocused()))) return null;
  if (!move) return 0;
  const bounds = win.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  return approachDistance(bounds, area, screen.getCursorScreenPoint());
});

ipcMain.handle("walk-step", (_event, direction, distance) => {
  if (!win || win.isDestroyed()) return null;
  const bounds = win.getBounds();
  const workArea = screen.getDisplayMatching(bounds).workArea;
  const safeDistance = Math.min(24, Math.max(0, Number(distance) || 0));
  const result = advanceWithinWorkArea(bounds, workArea, direction, safeDistance);
  win.setPosition(result.x, bounds.y);
  return result;
});

ipcMain.handle("loader-done", event => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
  return loaderWindow?.ready();
});

// 淡出后鼠标可能一直没动。让第一帧用当前坐标恢复小菲身上的命中和桌面穿透。
ipcMain.handle("loader-pointer", event => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents || loaderWindow?.loading) return;
  const { x,y } = win.getContentBounds();
  const cursor = screen.getCursorScreenPoint();
  return { x:cursor.x - x, y:cursor.y - y };
});

ipcMain.handle("set-foot-dock", (_event, open) => {
  if (!win || win.isDestroyed()) return { open: false, height: 0 };
  if (open) releaseSeat(true);
  const b = win.getBounds();
  if (!open) {
    if (footDock.open && footDock.height > 0) {
      const height = Math.max(1, b.height - footDock.height);
      footDock = { open: false, height: 0 };
      setWindowBoundsSafe(b.x, b.y, b.width, height);
    } else {
      footDock = { open: false, height: 0 };
    }
    return { ...footDock };
  }
  if (footDock.open) return { ...footDock };
  const area = screen.getDisplayMatching(b).workArea;
  const grow = FOOT_DOCK_HEIGHT;
  const spaceBelow = area.y + area.height - (b.y + b.height);
  const overflow = Math.max(0, grow - Math.max(0, spaceBelow));
  footDock = { open: true, height: grow };
  setWindowBoundsSafe(b.x, b.y - overflow, b.width, b.height + grow);
  return { ...footDock };
});

ipcMain.on("set-size", (_event, width, height) => {
  applyPetSize(width, height);
});

ipcMain.on("open-settings", (_event, section) => openSettingsWindow(section));
ipcMain.on("open-studio", (_event, mode) => openStudioWindow(mode));

// 只接收来自桌宠的定尺寸 PNG，路径必须经系统保存对话框选择。
let photoDialog = false;
ipcMain.handle("save-pet-photo", async (event, bytes) => {
  if (photoDialog || !win || win.isDestroyed() || event.sender !== win.webContents ||
      !(bytes instanceof Uint8Array) || bytes.byteLength < 32 || bytes.byteLength > 8*1024*1024 ||
      !playOptions(loadSettings()).petCamera) return "error";
  const png = Buffer.from(bytes);
  if (png.toString("hex",0,8) !== "89504e470d0a1a0a" ||
      png.readUInt32BE(16) !== 1080 || png.readUInt32BE(20) !== 1350 || nativeImage.createFromBuffer(png).isEmpty()) return "error";
  photoDialog = true;
  try {
    const name = "小菲-" + new Date().toLocaleString("sv-SE").replace(/\D/g,"") + ".png";
    const {canceled,filePath} = await dialog.showSaveDialog(win, {
      title:"保存小菲的拍立得", defaultPath:path.join(app.getPath("pictures"), name),
      filters:[{name:"PNG 图片",extensions:["png"]}],
    });
    if (canceled || !filePath || !playOptions(loadSettings()).petCamera) return "cancel";
    if (path.extname(filePath).toLowerCase() !== ".png") return "error";
    await fs.promises.writeFile(filePath,png);
    return "saved";
  } catch {
    return "error";
  } finally { photoDialog = false; }
});

ipcMain.on("pet-command", (_event, cmd) => {
  if (!win || win.isDestroyed()) return;
  win.showInactive();
  win.setAlwaysOnTop(alwaysOnTop, "screen-saver");
  win.webContents.send("tray-command", { cmd });
});

ipcMain.on("studio-apply-outfit", (_event, id) => {
  if (!win || win.isDestroyed()) return;
  win.webContents.send("tray-command", { cmd: "apply-outfit", id });
});

ipcMain.on("studio-play-action", (_event, motion) => {
  if (!win || win.isDestroyed()) return;
  win.webContents.send("tray-command", { cmd: "play-action", motion });
});

ipcMain.handle("get-settings", () => collectSettings());

ipcMain.handle("set-settings", (_event, partial) => {
  const next = partial && typeof partial === "object" ? partial : {};
  if (typeof next.alwaysOnTop === "boolean") {
    alwaysOnTop = next.alwaysOnTop;
    saveSettings({ alwaysOnTop });
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(alwaysOnTop, "screen-saver");
    sendToRenderer("tray-command", { cmd: "top", on: alwaysOnTop });
  }
  if (typeof next.walkMode === "boolean") {
    saveSettings({ walkMode: next.walkMode });
  }
  if (visitModes.includes(next.visitMode)) saveSettings({ visitMode: next.visitMode });
  const games = playPatch(next);
  if (Object.keys(games).length) saveSettings(games);
  if (typeof next.apiKey === "string") {
    const key = next.apiKey.trim();
    if (key) saveSettings({ deepseekKey: key });
  }
  if (Number.isInteger(next.sizeIndex) && PET_SIZE_STEPS[next.sizeIndex]) {
    const [width, height] = PET_SIZE_STEPS[next.sizeIndex];
    applyPetSize(width, height);
  }
  if (Number.isFinite(next.scale)) {
    applyPetScale(next.scale);
  }
  if (Number.isFinite(next.opacity)) {
    saveSettings({ opacity: clampOpacity(next.opacity) });
  }
  if (Number.isFinite(next.soundVolume)) {
    saveSettings({ soundVolume: clampVolume(next.soundVolume) });
  }
  if (typeof next.soundMuted === "boolean") {
    saveSettings({ soundMuted: next.soundMuted });
  }
  if (typeof next.soundVoice === "boolean") {
    saveSettings({ soundVoice: next.soundVoice });
  }
  if (typeof next.gaze === "boolean") {
    gazeEnabled = next.gaze;
    saveSettings({ gaze: next.gaze });
  }
  if (typeof next.autoStart === "boolean") {
    saveSettings({ autoStart: next.autoStart });
    applyAutoStart(next.autoStart);
  }
  const snapshot = collectSettings();
  sendToRenderer("settings-changed", snapshot);
  return snapshot;
});

ipcMain.handle("toggle-top", () => {
  alwaysOnTop = !alwaysOnTop;
  win?.setAlwaysOnTop(alwaysOnTop, "screen-saver");
  return alwaysOnTop;
});

ipcMain.handle("is-top", () => alwaysOnTop);

ipcMain.handle("check-update", async () => {
  if (!useAutoUpdate) return { ok: false, error: "no-feed" };
  let lastError = null;
  for (let position = feedPos; position < feedPlan.length; position += 1) {
    await applyFeed(position);
    const label = planLabel(position);
    try {
      const result = await autoUpdater.checkForUpdates();
      return {
        ok: true,
        version: result && result.updateInfo && result.updateInfo.version,
        feed: label,
      };
    } catch (err) {
      lastError = String((err && err.message) || err);
      logUpdate("warn", "manual check failed on", label, lastError);
    }
  }
  return { ok: false, error: lastError || "all-feeds-failed" };
});

ipcMain.on("install-update", () => {
  if (!useAutoUpdate) return;
  if (updateDownloaded) {
    logUpdate("info", "quit-and-install");
    autoUpdater.quitAndInstall();
    return;
  }
  // 没下载完就点「安装更新」时，原来什么都不发生；现在明确告诉她
  logUpdate("warn", "install-update before download finished");
  sendToRenderer("update-not-ready", updateAvailableVersion || "");
});

ipcMain.on("quit", () => app.quit());

// ---------- DeepSeek 对话 ----------
const DEEPSEEK_BASE = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

ipcMain.handle("llm-chat", async (_event, history) => {
  const settings = loadSettings();
  const apiKey = (process.env.DEEPSEEK_API_KEY || settings.deepseekKey || "").trim();
  if (!apiKey) return { ok: false, error: "no-key" };
  if (!/^[\x20-\x7E]+$/.test(apiKey)) return { ok: false, error: "bad-key" };
  if (!Array.isArray(history) || history.length === 0) return { ok: false, error: "bad-input" };
  try {
    const res = await fetch(`${DEEPSEEK_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: history,
        max_tokens: 200,
        temperature: 0.9,
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch {}
      return { ok: false, error: "http", status: res.status, detail };
    }
    const data = await res.json();
    const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
    return { ok: true, content: String(content).trim() };
  } catch (err) {
    return { ok: false, error: "network", detail: String((err && err.message) || err) };
  }
});

ipcMain.on("set-api-key", (_event, key) => {
  saveSettings({ deepseekKey: String(key || "").trim() });
});

// ---------- 官方 / 导入服装 ----------
function userOutfitRoot() {
  return path.join(app.getPath("userData"), "outfits");
}

function bundledOfficialRoot() {
  return path.join(__dirname, "models", "official");
}

function findPmx(dir, depth = 0) {
  if (depth > 4) return null;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  const pmx = files.find((n) => n.toLowerCase().endsWith(".pmx"));
  if (pmx) return path.join(dir, pmx);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const name = e.name.toLowerCase();
    if (name === "tex" || name === "textures" || name.startsWith(".")) continue;
    const found = findPmx(path.join(dir, e.name), depth + 1);
    if (found) return found;
  }
  return null;
}

function sanitizeId(name) {
  const ascii = String(name || "")
    .replace(/[^\w-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (ascii && /[a-zA-Z0-9]/.test(ascii)) return ascii.toLowerCase();
  return "outfit";
}

function guessOutfitMeta(folderName, pmxName) {
  const s = `${folderName} ${pmxName}`.toLowerCase();
  if (/兔|bunny|rabbit/.test(s)) {
    return { id: "bunny", name: "官方兔女郎", emotion: "wink", line: "兔女郎小菲柱上线喵！" };
  }
  if (/2\.0|2_0|mmd[_-]?2|v2/.test(s)) {
    return { id: "v2", name: "官方 2.0", emotion: "star", line: "2.0 新形象，关注塔菲谢谢喵！" };
  }
  if (/1883/.test(s)) {
    return { id: "1883off", name: "官方 1883", emotion: "happy", line: "1883 发明家套装喵！" };
  }
  const id = sanitizeId(folderName);
  return {
    id: id === "outfit" ? `imp_${Date.now().toString(36)}` : id,
    name: folderName || path.parse(pmxName).name || "导入服装",
    emotion: "happy",
    line: "换好新衣服了喵！",
  };
}

function readManifest(dir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "outfit.json"), "utf8"));
    if (!raw || typeof raw !== "object") return null;
    return raw;
  } catch {
    return null;
  }
}

function describeOutfitDir(dir, imported) {
  const pmx = findPmx(dir);
  if (!pmx) return null;
  const folderName = path.basename(dir);
  const meta = readManifest(dir) || guessOutfitMeta(folderName, path.basename(pmx));
  return {
    id: String(meta.id || folderName),
    name: String(meta.name || folderName),
    emotion: String(meta.emotion || "happy"),
    line: String(meta.line || "换好新衣服了喵！"),
    pmxUrl: pathToFileURL(pmx).href,
    imported: Boolean(imported),
  };
}

function listExtraOutfits() {
  const items = [];
  const seen = new Set();
  const groups = [
    { root: bundledOfficialRoot(), imported: false },
    { root: userOutfitRoot(), imported: true },
  ];
  for (const { root, imported } of groups) {
    if (!fs.existsSync(root)) continue;
    let names = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names) {
      const dir = path.join(root, name);
      try {
        if (!fs.statSync(dir).isDirectory()) continue;
      } catch {
        continue;
      }
      const item = describeOutfitDir(dir, imported);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

ipcMain.handle("list-outfits", () => listExtraOutfits());

ipcMain.handle("import-outfit", async () => {
  if (!win || win.isDestroyed()) return { ok: false, error: "no-window" };
  const wasTop = alwaysOnTop;
  try {
    win.setAlwaysOnTop(false);
  } catch {}
  let picked;
  try {
    picked = await dialog.showOpenDialog(win, {
      title: "选择官方模型文件夹（里面要有 .pmx 和贴图）",
      properties: ["openDirectory"],
    });
  } finally {
    if (win && !win.isDestroyed() && wasTop) {
      win.setAlwaysOnTop(true, "screen-saver");
    }
  }
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, error: "cancel" };
  const selected = picked.filePaths[0];
  const pmx = findPmx(selected);
  if (!pmx) return { ok: false, error: "no-pmx" };
  const srcDir = path.dirname(pmx);
  const meta = guessOutfitMeta(path.basename(srcDir), path.basename(pmx));
  const root = userOutfitRoot();
  fs.mkdirSync(root, { recursive: true });
  let id = meta.id;
  let dest = path.join(root, id);
  let n = 2;
  while (fs.existsSync(dest)) {
    id = `${meta.id}_${n}`;
    dest = path.join(root, id);
    n += 1;
  }
  fs.cpSync(srcDir, dest, { recursive: true });
  const saved = {
    id,
    name: meta.name,
    emotion: meta.emotion,
    line: meta.line,
  };
  fs.writeFileSync(path.join(dest, "outfit.json"), JSON.stringify(saved, null, 2), "utf8");
  const item = describeOutfitDir(dest, true);
  if (!item) return { ok: false, error: "copy-failed" };
  return { ok: true, outfit: item };
});

// ---------------------------------------------------------------------------
// 伴随功能：无级缩放 / 开机自启 / 全局热键 / 视线跟随 / AI 状态接口
// ---------------------------------------------------------------------------

const {
  SCALE_MIN,
  SCALE_MAX,
  clampScale,
  scaleToSize,
  widthToScale,
  clampOpacity,
  clampVolume,
} = require("./pet-scale.cjs");

const AGENT_PORT_BASE = 27430;

let gazeTimer = null;
let gazeEnabled = true;
let agentServer = null;
let agentPort = 0;
const registeredShortcuts = [];

// 当前倍率：优先按窗口实际宽度算（用户可能拖过它），窗口没了就退回设置
function currentScale() {
  if (win && !win.isDestroyed()) {
    const [width] = win.getSize();
    return widthToScale(width);
  }
  return clampScale(loadSettings().scale || 1);
}

function applyPetScale(value) {
  const scale = clampScale(value);
  saveSettings({ scale });
  if (!win || win.isDestroyed()) return scale;
  const [width, height] = scaleToSize(scale);
  applyPetSize(width, height);
  return scale;
}

function applyAutoStart(enabled) {
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled), path: process.execPath, args: [] });
  } catch (error) {
    console.warn("taffy: 开机自启设置失败", error && error.message);
  }
}

function togglePetVisible() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible()) win.hide();
  else {
    win.showInactive();
    win.setAlwaysOnTop(alwaysOnTop, "screen-saver");
  }
}

// 全局热键：P 显示/隐藏、S 设置、O 在不透明和半透明之间切
function registerGlobalShortcuts() {
  const { globalShortcut } = require("electron");
  const bind = (accelerator, handler) => {
    try {
      if (globalShortcut.register(accelerator, handler)) registeredShortcuts.push(accelerator);
      else console.warn("taffy: 热键被占用 " + accelerator);
    } catch (error) {
      console.warn("taffy: 热键注册失败 " + accelerator, error && error.message);
    }
  };
  bind("CommandOrControl+Alt+P", () => togglePetVisible());
  bind("CommandOrControl+Alt+S", () => openSettingsWindow());
  bind("CommandOrControl+Alt+O", () => {
    const next = clampOpacity(loadSettings().opacity) > 0.8 ? 0.55 : 1;
    saveSettings({ opacity: next });
    sendToRenderer("settings-changed", collectSettings());
  });
}

// 视线跟随：主进程轮询全局光标，把"相对宠物身体中心的方向"发给渲染层。
// 只有方向变了才发（省 IPC）；和悬停时的 lastPointer 用同一套 nx / ny 约定：
// nx 右正、ny 上正。
function startGazePolling() {
  if (gazeTimer) return;
  let last = "";
  gazeTimer = setInterval(() => {
    if (!gazeEnabled || !win || win.isDestroyed() || !win.isVisible()) return;
    let cursor;
    try {
      cursor = screen.getCursorScreenPoint();
    } catch {
      return;
    }
    const bounds = win.getBounds();
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height * 0.6;
    const nx = Math.max(-1, Math.min(1, (cursor.x - cx) / 320));
    const ny = Math.max(-1, Math.min(1, -(cursor.y - cy) / 320));
    const key = nx.toFixed(2) + "," + ny.toFixed(2);
    if (key === last) return;
    last = key;
    sendToRenderer("tray-command", { cmd: "gaze", nx, ny });
  }, 90);
}

function agentToken() {
  const saved = loadSettings();
  if (saved.agentToken) return saved.agentToken;
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let token = "";
  for (let i = 0; i < 20; i++) token += alphabet[Math.floor(Math.random() * alphabet.length)];
  saveSettings({ agentToken: token });
  return token;
}

// AI 编程代理状态接口。只监听 127.0.0.1，并且要带 token ——
// 浏览器里的任意网页都可能往 localhost 发 POST，没有 token 就等于谁都能指挥桌宠。
function startAgentServer() {
  if (agentServer) return;
  const { createAgentServer, DEFAULT_PORT } = require("./agent-server.cjs");
  const token = agentToken();
  const server = createAgentServer({
    token,
    port: AGENT_PORT_BASE || DEFAULT_PORT,
    onStatus: (payload) => {
      sendToRenderer("tray-command", { cmd: "agent", state: payload.state, text: payload.text });
    },
  });
  server
    .listen()
    .then((boundPort) => {
      agentServer = server;
      agentPort = boundPort;
      // 把端口和 token 落一份到 userData：外部脚本不用再从设置窗口里抄，
      // 排查"接口起没起来"也有个抓手（GUI 进程的 console.log 在 Windows 上看不见）
      try {
        fs.writeFileSync(
          path.join(app.getPath("userData"), "agent.json"),
          JSON.stringify({ port: boundPort, token, url: "http://127.0.0.1:" + boundPort + "/status" }, null, 2)
        );
      } catch {}
      console.log("taffy: AI 状态接口 http://127.0.0.1:" + boundPort + "/status");
    })
    .catch((error) => {
      console.warn("taffy: AI 状态接口起不来", error && error.message);
    });
  return;
}

function startCompanionFeatures() {
  gazeEnabled = loadSettings().gaze !== false;
  if (loadSettings().autoStart) applyAutoStart(true);
  registerGlobalShortcuts();
  startGazePolling();
  startAgentServer();
}

app.on("will-quit", () => {
  if (gazeTimer) {
    clearInterval(gazeTimer);
    gazeTimer = null;
  }
  if (agentServer) {
    try {
      agentServer.close();
    } catch {}
    agentServer = null;
  }
  try {
    require("electron").globalShortcut.unregisterAll();
  } catch {}
});

ipcMain.handle("remove-outfit", (_event, id) => {
  const safe = sanitizeId(id);
  if (!safe || safe === "outfit") return { ok: false, error: "bad-id" };
  const dest = path.join(userOutfitRoot(), String(id));
  const root = path.resolve(userOutfitRoot());
  const resolved = path.resolve(dest);
  if (resolved === root || !resolved.startsWith(root + path.sep)) {
    return { ok: false, error: "bad-path" };
  }
  if (!fs.existsSync(resolved)) return { ok: false, error: "missing" };
  fs.rmSync(resolved, { recursive: true, force: true });
  return { ok: true };
});
