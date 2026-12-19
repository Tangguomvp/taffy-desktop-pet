// 仅在得到反馈时生成，动画结束后释放。避免在桌宠的透明区域拦截鼠标。
function particle(root, node, x, y, size, frames, duration, delay = 0) {
  node.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px;
    display:grid;place-items:center;line-height:1;pointer-events:none;z-index:5;
    font:bold ${size}px/1 "Segoe UI Symbol",sans-serif;filter:drop-shadow(0 1px 1px white)`;
  node.setAttribute("aria-hidden", "true");
  root.append(node);
  const motion = node.animate(frames, { duration, delay, fill: "both", easing: "ease-out" });
  motion.onfinish = motion.oncancel = () => node.remove();
}
export function pop(root, x, y, kind) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const feed = kind === "feed", big = kind === "trick";
  const scale = Math.min(1, root.clientWidth / 330);
  if (feed) {
    const img = new Image();
    img.src = "./play-fish.svg";
    particle(root, img, x, y, 48 * scale, [
      { transform: "translate(100%,100%) scale(.4)", opacity: 0 },
      { transform: "translate(0, -20%) rotate(-25deg)", opacity: 1, offset: .5 },
      { transform: "translate(-50%, -20%) scale(.1)", opacity: 0 },
    ], 820);
  }
  const count = big ? 16 : 7;
  for (let i = 0; i < count; i++) {
    const glyph = document.createElement("span");
    glyph.textContent = i % 3 === 0 ? "✦" : "♥";
    const dx = (i % 2 ? -1 : 1) * (44 + Math.random() * (big ? 126 : 50)) * scale;
    const dy = (45 + Math.random() * (big ? 132 : 62)) * scale;
    const end = `translate(${dx}px,${-dy}px) rotate(${dx / 4}deg)`;
    particle(root, glyph, x, y, (15 + Math.random() * 16) * scale, [
      { transform: "scale(.15)", opacity: 0 },
      { opacity: 1, offset: .25 },
      { transform: end, opacity: 0 },
    ], big ? 1650 : 1000, i * 48 + (feed ? 470 : 0));
    glyph.style.color = ["#ffaf45", "#fc557e", "#fa8ca6"][i % 3];
  }
}
