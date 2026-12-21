// QA 用的 window.pet 桩：让桌宠渲染层能在隐藏窗口里独立跑起来（不连主进程）
const { contextBridge, ipcRenderer } = require("electron");
const noop = () => {};
const off = () => () => {};
const commandListeners = [];
const settingsListeners = [];
let visitDx = null, travel = 0, docked = false;
contextBridge.exposeInMainWorld("__qaVisits", {
  route: dx => { visitDx = dx; },
  x: () => travel,
  seated: () => docked,
  mode: visitMode => settingsListeners.forEach(cb => cb({visitMode})),
  settings: patch => settingsListeners.forEach(cb => cb(patch)),
});

contextBridge.exposeInMainWorld("pet", {
  ignoreMouse: noop,
  moveBy: noop,
  seatDock: active => { docked = active; },
  loaderDone: noop,
  setSize: noop,
  setApiKey: noop,
  openSettings: noop,
  petCommand: noop,
  openStudio: noop,
  studioApplyOutfit: noop,
  studioPlayAction: noop,
  installUpdate: noop,
  quit: noop,
  visitPlan: move => Promise.resolve(move ? visitDx : 0),
  walkStep: (direction, step) => {
    const movedX = visitDx === null ? 0 : direction * step;
    travel += movedX;
    if (movedX) ipcRenderer.send("qa-position",travel);
    return Promise.resolve({ x: travel, movedX, direction, hitEdge: false, distToEdge: 400 });
  },
  setFootDock: () => Promise.resolve({ height: 0 }),
  toggleTop: () => Promise.resolve(true),
  isTop: () => Promise.resolve(false),
  chat: () => Promise.resolve({ content: "EMOTION: smile\n喵" }),
  getSettings: () =>
    Promise.resolve({
      walkMode: false,
      walkModeSaved: true,
      top: false,
      scale: 1,
      opacity: 1,
      soundVolume: 0.7,
      soundMuted: true, // QA 里默认静音，免得连续播一堆音效
      soundVoice: true,
      gaze: true,
      rendererBuild: "sleep-nap-1",
    }),
  setSettings: () => Promise.resolve({}),
  checkUpdate: () => Promise.resolve({ status: "none" }),
  listOutfits: () => Promise.resolve([]),
  importOutfit: () => Promise.resolve({ ok: false, error: "cancel" }),
  removeOutfit: () => Promise.resolve({ ok: true }),
  onSettings: cb => { settingsListeners.push(cb); return noop; },
  onUpdate: off,
  onTrayCommand: (cb) => {
    commandListeners.push(cb);
    return () => {};
  },
});

// QA 专用：让脚本能"假装主进程发来一条 tray-command"，用来端到端验
// 视线跟随、AI 状态这些 IPC 通道（生产环境的 preload 里没有这个桥）
contextBridge.exposeInMainWorld("__qaEmitTray", (msg) => {
  for (const cb of commandListeners) {
    try {
      cb(msg);
    } catch (error) {
      console.error("qa emit failed", error);
    }
  }
});
