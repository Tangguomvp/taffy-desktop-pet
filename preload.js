const { contextBridge, ipcRenderer } = require("electron");

// 原生拖动区不会派发普通 pointerdown/up，卡片提示由窗口实际移动状态驱动。
ipcRenderer.on("loader-moving", (_event, active) => {
  document.querySelector(".loader-card")?.classList.toggle("dragging", active);
});

contextBridge.exposeInMainWorld("pet", {
  openQuickMenu: (x,y,state) => ipcRenderer.send("quick-menu-open", {x,y,state}),
  updateQuickMenu: state => ipcRenderer.send("quick-menu-update", state),
  closeQuickMenu: () => ipcRenderer.send("quick-menu-close"),
  ignoreMouse: (ignore) => ipcRenderer.send("ignore-mouse", ignore),
  moveBy: (dx, dy) => ipcRenderer.send("move-by", dx, dy),
  seatDock: active => ipcRenderer.send("seat-dock", Boolean(active)),
  walkStep: (direction, distance) => ipcRenderer.invoke("walk-step", direction, distance),
  visitPlan: (move, preview) => ipcRenderer.invoke("visit-plan", move, preview),
  loaderDone: () => ipcRenderer.invoke("loader-done"),
  loaderPointer: () => ipcRenderer.invoke("loader-pointer"),
  setSize: (width, height) => ipcRenderer.send("set-size", width, height),
  setFootDock: (open) => ipcRenderer.invoke("set-foot-dock", open),
  toggleTop: () => ipcRenderer.invoke("toggle-top"),
  isTop: () => ipcRenderer.invoke("is-top"),
  chat: (history) => ipcRenderer.invoke("llm-chat", history),
  setApiKey: (key) => ipcRenderer.send("set-api-key", key),
  getSettings: () => ipcRenderer.invoke("get-settings"),
  setSettings: (partial) => ipcRenderer.invoke("set-settings", partial),
  onSettings: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on("settings-changed", listener);
    return () => ipcRenderer.removeListener("settings-changed", listener);
  },
  openSettings: section => ipcRenderer.send("open-settings", ["play", "companion", "day"].includes(section) ? section : undefined),
  onPlaySettings: cb => {
    const show = (_event, section) => cb(section);
    ipcRenderer.on("focus-play-settings", show);
    return () => ipcRenderer.removeListener("focus-play-settings", show);
  },
  savePetPhoto: bytes => ipcRenderer.invoke("save-pet-photo", bytes),
  petCommand: (cmd) => ipcRenderer.send("pet-command", cmd),
  openStudio: (mode) => ipcRenderer.send("open-studio", mode),
  studioApplyOutfit: (id) => ipcRenderer.send("studio-apply-outfit", id),
  studioPlayAction: (motion) => ipcRenderer.send("studio-play-action", motion),
  checkUpdate: () => ipcRenderer.invoke("check-update"),
  installUpdate: () => ipcRenderer.send("install-update"),
  onUpdate: (channel, cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onTrayCommand: (cb) => {
    const listener = (_event, cmd) => cb(cmd);
    ipcRenderer.on("tray-command", listener);
    return () => ipcRenderer.removeListener("tray-command", listener);
  },
  quit: () => ipcRenderer.send("quit"),
  listOutfits: () => ipcRenderer.invoke("list-outfits"),
  importOutfit: () => ipcRenderer.invoke("import-outfit"),
  removeOutfit: (id) => ipcRenderer.invoke("remove-outfit", id),
});
