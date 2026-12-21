// Windows 的原生标题栏负责移动和捕获鼠标。只监听桌宠自己的移动会话，
// 即使模型解析占满渲染线程，也不需要轮询光标、鼠标按键或模拟鼠标事件。
const ENTER_SIZE_MOVE = 0x0231;
const EXIT_SIZE_MOVE = 0x0232;

// 与 style.css 中的 #loader 对齐。保留阴影，卡片周围的大块透明区域让给桌面。
function loadingRegion(width, height) {
  const cardWidth = Math.min(252, width - 20);
  const left = Math.max(0, Math.floor((width - cardWidth) / 2) - 7);
  const top = Math.max(0, Math.floor(height * .46 - 88) - 6);
  const bottom = Math.min(height, Math.ceil(height * .46 + 88) + 12);
  return { x:left, y:top, width:width - left * 2, height:bottom - top };
}

function attachLoader(win, native = process.platform === "win32") {
  let loading = false, moving = false, waiting = null;
  const alive = () => !win.isDestroyed() && !win.webContents.isDestroyed();
  function reshape() {
    if (!loading || !native || !alive()) return;
    win.setShape([loadingRegion(...win.getContentSize())]);
  }
  function reset() {
    moving = false;
    if (waiting) waiting.resolve();
    waiting = null;
  }
  function start() {
    reset();
    loading = true;
    win.setIgnoreMouseEvents(false);
    reshape();
  }
  function finish() {
    loading = false;
    if (alive() && native) win.setShape([]);
    reset();
  }
  function setMoving(next) {
    if (!loading || next === moving || !alive()) return;
    moving = next;
    win.webContents.send("loader-moving", next);
    if (!next && waiting) finish();
  }

  if (native) {
    win.hookWindowMessage(ENTER_SIZE_MOVE, () => setMoving(true));
    win.hookWindowMessage(EXIT_SIZE_MOVE, () => setMoving(false));
  }
  win.webContents.on("did-start-loading",start);
  win.on("resize",reshape);
  win.on("hide", () => setMoving(false));
  win.on("blur", () => setMoving(false));
  win.on("closed", () => { loading = false; reset(); });
  win.webContents.on("render-process-gone",finish);
  return {
    get loading() { return loading; },
    get moving() { return moving; },
    // 已经抓住卡片时先等系统结束本次移动，松手后再显出小菲。
    ready() {
      if (!loading) return;
      if (!moving) return finish();
      if (!waiting) {
        let resolve;
        const promise = new Promise(done => { resolve = done; });
        waiting = { promise, resolve };
      }
      return waiting.promise;
    },
  };
}

module.exports = { attachLoader, loadingRegion };
