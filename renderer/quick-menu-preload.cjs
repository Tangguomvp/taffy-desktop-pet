const { contextBridge, ipcRenderer } = require("electron");

// 不向页面暴露 ipcRenderer、桌宠的主 preload 或设置里的凭据。
let ticket = 0;
contextBridge.exposeInMainWorld("quickMenu", {
  onState(callback) {
    const receive = (_event, id, state) => {
      ticket = id;
      callback(state);
    };
    ipcRenderer.on("quick-menu-state", receive);
    return () => ipcRenderer.removeListener("quick-menu-state", receive);
  },
  ready: height => ipcRenderer.send("quick-menu-ready", ticket, height),
  select: id => ipcRenderer.send("quick-menu-select", ticket, id),
});
