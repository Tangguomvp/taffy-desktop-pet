import { EXTRA_ACTIONS } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

// 横向并排演示手势和全身动作。每个镜头按较长动作的原始时长播放，短动作居中起落。
export function createActionReel({ models, scene, renderer, camera, caption, canvas, g }) {
  const columns = EXTRA_ACTIONS.length / 2;
  const palette = [
    ["#ffdfdf", "#fff3e9", "#a03852"], ["#e1e7ff", "#fbf2ff", "#534d8c"],
    ["#d7efe7", "#faffe8", "#306954"], ["#ffe5c7", "#fff7e4", "#9c4a28"],
    ["#eddff7", "#fff2fb", "#8a4071"],
  ];
  const modelIndex = [0, 1, 2, 4, 3, 2, 3, 0, 1, 4];
  const pair = n => [n, n + columns];
  const spans = EXTRA_ACTIONS.map(a => previewElapsed(a, 1));
  const lengths = Array.from({ length: columns }, (_, n) =>
    Math.ceil(30 * (0.28 + Math.max(...pair(n).map(i => spans[i])))));
  const frames = lengths.reduce((a, b) => a + b);
  let lastScene = -1;
  renderer.setSize(528, 644);
  camera.aspect = 528 / 644;
  camera.updateProjectionMatrix();
  function panel(x, y, w, h, r, fill) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = fill;
    g.fill();
  }
  function poseCard(i, x, y, w, h, elapsed, time, still) {
    const action = EXTRA_ACTIONS[i];
    const { mesh, secondary } = models[modelIndex[i]];
    const [top, bottom, ink] = palette[(i + (i >= columns ? 2 : 0)) % palette.length];
    const gradient = g.createLinearGradient(x, y, x, y + h);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    panel(x, y, w, h, still ? 26 : 38, gradient);

    const cx = x + w / 2;
    const drawHeight = still ? 370 : 598;
    const drawWidth = drawHeight * camera.aspect;
    const shadowY = y + drawHeight * .95;
    g.save();
    g.translate(cx, shadowY);
    g.scale(drawHeight / 460, drawHeight / 3300);
    const shadow = g.createRadialGradient(0, 0, 1, 0, 0, 122);
    shadow.addColorStop(0, "#55253c42");
    shadow.addColorStop(1, "#55253c00");
    g.fillStyle = shadow;
    g.fillRect(-122, -122, 244, 244);
    g.restore();

    const pose = samplePreviewPose(mesh, action, elapsed, time, spans[i]);
    applyMotionPose(mesh, pose);
    if (!still) secondary.update(1 / 30, 1);
    scene.add(mesh);
    renderer.render(scene, camera);
    scene.remove(mesh);
    g.drawImage(renderer.domElement, cx - drawWidth / 2, y, drawWidth, drawHeight);
    const number = String(i + 1).padStart(2, "0");
    if (!still) caption(number, x + 48, y + 52, 26, ink);
    caption(action.name, cx, y + h - (still ? 22 : 32), still ? 22 : 32, ink);
  }
  function frame(index, still) {
    let shot = 0, local = index;
    while (shot < columns - 1 && local >= lengths[shot]) local -= lengths[shot++];
    const width = still ? 1600 : 1280, height = still ? 984 : 784;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fffaf6";
    g.fillRect(0, 0, width, height);
    caption("小菲的动作放映室", 38, 61, 34, "#502e40", "left");
    if (still) {
      caption("新增动作  /  10 款", width - 40, 59, 23, "#ad445e", "right");
      EXTRA_ACTIONS.forEach((a, i) => {
        poseCard(i, 32 + 310 * (i % columns), 94 + 438 * Math.floor(i / columns), 296, 422,
          spans[i] * a.phase, .6, true);
      });
    } else {
      if (lastScene !== shot) {
        for (const model of models) model.secondary.reset();
        lastScene = shot;
      }
      caption("0" + (shot + 1) + "   /   05", width - 40, 58, 23, "#ad445e", "right");
      lengths.forEach((length, i) => {
        const x = width - 486 + i * 66;
        const progress = i < shot ? 1 : i > shot ? 0 : local / (length - 1);
        panel(x, 46, 56, 7, 4, "#efdcdd");
        if (progress > 0) panel(x, 46, 56 * progress, 7, 4, "#ca4d70");
      });
      pair(shot).forEach((i, col) => {
        const start = (lengths[shot] / 30 - spans[i]) * .5;
        poseCard(i, 32 + col * 618, 88, 598, 664, Math.max(0, local / 30 - start), index / 30, false);
      });
    }
    return (still ? canvas.toDataURL() : canvas.toDataURL("image/jpeg", .96)).split(",")[1];
  }
  return { frames, frame };
}
