const menu = document.getElementById("menu");
const quick = document.getElementById("quick");
const bridge = window.quickMenu;
const buttons = [...menu.querySelectorAll("button")];
const byAction = Object.fromEntries(buttons.map(button => [button.dataset.act, button]));
const focusLabels = {
  running: ["暂停", "暂停专注"],
  paused: ["继续", "继续专注"],
  idle: ["专注", "开始专注"],
};

function available() {
  return buttons.filter(b => !b.disabled && b.getClientRects().length);
}

function focus(button) {
  clearMarker();
  button.focus({ preventScroll: true });
  button.dataset.keyboard = "";
  button.scrollIntoView({ block: "nearest" });
}

bridge.onState(state => {
  const snacks = Number.isSafeInteger(state.snacks) && state.snacks > 0 ? state.snacks : 0;
  const feedLabel = snacks ? "喂一条小鱼干，还剩 " + snacks + " 条" : "鱼干吃完了，去游乐屋玩一局就能获得";
  byAction.feed.disabled = !snacks;
  byAction.feed.classList.toggle("large", snacks > 99);
  byAction.feed.title = feedLabel;
  byAction.feed.setAttribute("aria-label", feedLabel);
  document.getElementById("snacks").textContent = snacks > 999 ? "999+" : String(snacks);

  byAction["day-draw"].hidden = !state.magicDraw;
  byAction["day-photo"].hidden = !state.petCamera;
  const timer = byAction["day-focus"];
  timer.hidden = !state.focusTimer;
  const [short, full] = focusLabels[state.focus] ?? focusLabels.idle;
  timer.querySelector("span").textContent = short;
  timer.title = full;
  timer.setAttribute("aria-label", full);
  quick.hidden = !state.magicDraw && !state.petCamera && !state.focusTimer;

  const scale = Number.isFinite(state.scale) ? Math.round(100 * state.scale) : 100;
  document.getElementById("scale").textContent = scale + "%";
  byAction.smaller.disabled = !state.canShrink;
  byAction.bigger.disabled = !state.canGrow;

  if (!menu.contains(document.activeElement)) {
    clearMarker();
    window.scrollTo(0, 0);
  }
  bridge.ready(Math.ceil(document.body.getBoundingClientRect().height));
});

// 仅在菜单失焦或关掉时清除键盘光标，库存刷新不打断用户的方向键操作。
function clearMarker() {
  menu.querySelector("[data-keyboard]")?.removeAttribute("data-keyboard");
}
function clearFocus() {
  clearMarker();
  if (menu.contains(document.activeElement)) document.activeElement.blur();
}
window.addEventListener("blur", clearFocus);
menu.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (button && !button.disabled) {
    if (button !== byAction.smaller && button !== byAction.bigger) clearFocus();
    bridge.select(button.dataset.act);
  }
});

window.addEventListener("pointerdown", event => {
  clearMarker();
  if (!menu.contains(event.target) && event.button === 0) bridge.select("close");
});
window.addEventListener("contextmenu", event => {
  event.preventDefault();
  bridge.select("close");
});

window.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    event.preventDefault();
    clearFocus();
    bridge.select("close");
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const current = document.activeElement;
  if (event.key === "Enter" || event.key === " ") {
    // 由原生按钮处理确认键，长按只执行一次。
    if (event.repeat) event.preventDefault();
    return;
  }
  if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End","Tab"].includes(event.key)) return;
  event.preventDefault();
  const items = available();
  const i = items.indexOf(current);
  if (!items.length) return;
  if (event.key === "Home") return focus(items[0]);
  if (event.key === "End") return focus(items.at(-1));
  if (i < 0) return focus(event.shiftKey ? items.at(-1) : items[0]);

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    // 按屏幕上的实际行列定位，小屏变为单列后也能跳到上下相邻的按钮。
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const center = el => [el.offsetLeft + el.offsetWidth / 2, el.offsetTop + el.offsetHeight / 2];
    const [x,y] = center(current);
    let nearest, best = Infinity;
    for (const button of items) {
      const [bx, by] = center(button);
      const dy = (by - y) * direction;
      if (dy <= 4) continue;
      const score = dy + .15 * Math.abs(bx - x);
      if (score < best) { best = score; nearest = button; }
    }
    if (nearest) focus(nearest);
    return;
  }
  const backward = event.key === "ArrowLeft" || event.shiftKey;
  focus(items[(i + (backward ? -1 : 1) + items.length) % items.length]);
});
