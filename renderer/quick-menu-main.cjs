const path = require("node:path");

const WIDTH = 286;
const commands = new Set([
  "feed", "day-draw", "day-photo", "day-focus", "day", "play", "companion", "chat",
  "outfits", "actions", "smaller", "bigger", "settings", "quit", "close",
]);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, Math.round(value)));

// 所有坐标都是逻辑像素，工作区原点可能为负。选中哪块屏幕取决于点击点。
function menuBounds(pet, point, area, height) {
  const w = Math.min(WIDTH, area.width);
  const h = clamp(height, 1, area.height);
  const x = n => clamp(n, area.x, area.x + area.width - w);
  const y = n => clamp(n, area.y, area.y + area.height - h);
  // 桌宠画布有透明边距。优先贴着人物边沿，顶部的气泡区域也可以摆菜单。
  const left = pet.x + pet.width * .20, right = pet.x + pet.width * .80;
  const top = pet.y + pet.height * .28, bottom = pet.y + pet.height;
  const sideY = y(point.y - 40);
  const middleX = x(point.x - w / 2);
  const candidates = [
    [x(Math.max(point.x + 3, right)), sideY],
    [x(Math.min(point.x - 3, left) - w), sideY],
    [middleX, y(Math.min(top, point.y - 3) - h)],
    [middleX, y(Math.max(bottom, point.y + 3))],
  ];
  function score([mx,my], index) {
    const overlapX = Math.max(0, Math.min(right,mx+w) - Math.max(left,mx));
    const overlapY = Math.max(0, Math.min(bottom,my+h) - Math.max(top,my));
    const dx = Math.max(0, mx-point.x, point.x-mx-w);
    const dy = Math.max(0, my-point.y, point.y-my-h);
    // 两侧都很窄时再考虑上、下方，尽量不压住人物或鼠标。
    return Math.hypot(dx,dy) + (index >= 2 ? 80 : 0) +
      5 * Math.sqrt(overlapX*overlapY) + (dx === 0 && dy === 0 ? 600 : 0);
  }
  const costs = candidates.map(score);
  const [mx,my] = candidates[costs.indexOf(Math.min(...costs))];
  return { x:mx, y:my, width:w, height:h };
}

function menuState(value) {
  const s = value || {};
  return {
    snacks: Number.isSafeInteger(s.snacks) && s.snacks > 0 ? s.snacks : 0,
    focus: ["running","paused"].includes(s.focus) ? s.focus : "idle",
    magicDraw: !!s.magicDraw, petCamera: !!s.petCamera, focusTimer: !!s.focusTimer,
    scale: Number.isFinite(s.scale) ? s.scale : 1,
    canShrink: !!s.canShrink, canGrow: !!s.canGrow,
  };
}

function setupQuickMenu({ getPetWindow, onSelect, onScale }, electron = require("electron")) {
  const { BrowserWindow, ipcMain, screen } = electron;
  let popup = null, active = null, serial = 0, idleTimer;
  const valid = w => w && !w.isDestroyed() && !w.webContents.isDestroyed();
  const from = (event, win) => valid(win) && event.sender === win.webContents;

  function finish(id = "close") {
    if (!active) return;
    clearTimeout(active.timeout);
    active = null; // hide 可能同步触发 blur，只派发一次。
    if (popup && valid(popup.win)) {
      const {win} = popup;
      win.hide();
      idleTimer = setTimeout(() => {
        if (!active && !win.isDestroyed()) win.destroy();
      }, 30000);
      idleTimer.unref();
    }
    onSelect(id);
  }

  const close = () => finish();
  function send() {
    if (active && popup?.loaded && valid(popup.win)) {
      popup.win.webContents.send("quick-menu-state", active.ticket, active.state);
    }
  }
  function update(state) {
    if (!active) return;
    active.state = menuState(state);
    send();
  }

  function create(owner) {
    const win = new BrowserWindow({
      parent:owner, show:false, width:WIDTH, height:420, frame:false, transparent:true,
      backgroundColor:"#00000000", hasShadow:false, roundedCorners:false, thickFrame:false,
      resizable:false, movable:false, skipTaskbar:true, focusable:true,
      autoHideMenuBar:true, minimizable:false, maximizable:false, fullscreenable:false,
      webPreferences: {
        preload:path.join(__dirname,"quick-menu-preload.cjs"),
        sandbox:true, nodeIntegration:false, contextIsolation:true,
      },
    });
    const page = popup = { win, owner, loaded:false };
    win.setMenu(null);
    const contents = owner.webContents;
    // 只放行菜单自身触发的缩放。Windows 可能稍后才送达 move 和 resize。
    const geometryChanged = () => {
      if (!active || active.scaling) return;
      const expected = active.scaledBounds;
      const actual = owner.getContentBounds();
      if (!expected || ["x","y","width","height"].some(k => actual[k] !== expected[k])) close();
    };
    const dismissEvents = { move:geometryChanged, resize:geometryChanged, hide:close, minimize:close };
    for (const [name,fn] of Object.entries(dismissEvents)) owner.on(name,fn);
    contents.on("did-start-loading", close);
    const destroy = () => {
      if (!win.isDestroyed()) win.destroy();
    };
    owner.once("closed", destroy);
    win.once("closed", () => {
      for (const [name,fn] of Object.entries(dismissEvents)) owner.removeListener(name,fn);
      contents.removeListener("did-start-loading", close);
      owner.removeListener("closed",destroy);
      if (popup !== page) return;
      clearTimeout(idleTimer);
      popup = null;
      close();
    });
    win.on("blur", close);
    win.webContents.setWindowOpenHandler(() => ({ action:"deny" }));
    win.webContents.on("will-navigate", e => e.preventDefault());
    win.webContents.once("render-process-gone", destroy);
    win.webContents.once("did-finish-load", () => {
      if (popup !== page) return;
      page.loaded = true;
      send();
    });
    win.loadFile(path.join(__dirname,"quick-menu.html")).catch(destroy);
  }

  ipcMain.on("quick-menu-open", (event, payload) => {
    const owner = getPetWindow();
    if (!from(event,owner)) return;
    if (!Number.isFinite(payload?.x) || !Number.isFinite(payload?.y)) return;
    if (popup && (popup.owner !== owner || !valid(popup.win))) {
      if (!popup.win.isDestroyed()) popup.win.destroy();
    }
    clearTimeout(idleTimer);
    if (active) clearTimeout(active.timeout);
    const pet = owner.getContentBounds();
    const point = { x:pet.x + clamp(payload.x,0,pet.width-1), y:pet.y + clamp(payload.y,0,pet.height-1) };
    const area = screen.getDisplayNearestPoint(point).workArea;
    const timeout = setTimeout(() => {
      if (popup && !popup.win.isDestroyed()) popup.win.destroy();
    }, 8000);
    timeout.unref();
    active = { ticket:++serial, pet, point, area, state:menuState(payload.state), timeout, shown:false };
    try {
      if (!popup) create(owner);
      else send();
    } catch { close(); }
  });
  ipcMain.on("quick-menu-close", event => {
    if (from(event,getPetWindow())) close();
  });
  ipcMain.on("quick-menu-update", (event,state) => {
    if (from(event,getPetWindow())) update(state);
  });
  ipcMain.on("quick-menu-ready", (event,ticket,height) => {
    if (!active || active.ticket !== ticket || !from(event,popup?.win) ||
        !Number.isFinite(height) || height <= 0) return;
    clearTimeout(active.timeout);
    const { win, owner } = popup;
    if (!valid(owner)) return close();
    const bounds = menuBounds(active.pet,active.point,active.area,Math.ceil(height));
    win.setBounds(bounds);
    if (!active.shown) {
      active.shown = true;
      win.setAlwaysOnTop(owner.isAlwaysOnTop(),"screen-saver");
      win.show();
      win.focus();
    }
  });
  ipcMain.on("quick-menu-select", (event,ticket,id) => {
    if (!active?.shown || active.ticket !== ticket || !from(event,popup?.win) || !commands.has(id)) return;
    if (id !== "smaller" && id !== "bigger") return finish(id);
    if (!valid(popup.owner) || !onScale) return close();
    const current = active;
    if (id === "smaller" ? !current.state.canShrink : !current.state.canGrow) return;
    current.scaling = true;
    try {
      const scale = onScale(id === "smaller" ? -.1 : .1);
      if (current !== active) return;
      current.scaledBounds = popup.owner.getContentBounds();
      update({ ...current.state, ...scale });
    } catch {
      if (current === active) finish("scale-error");
    } finally { current.scaling = false; }
  });
  return { close, update };
}

module.exports = { setupQuickMenu, menuBounds };
