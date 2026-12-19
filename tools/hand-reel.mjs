import { Vector3 } from "three";
import { CUTE_ACTIONS, HEART_ACTIONS } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

// 大图与手部特写直接拍同一时刻的模型，特写相机跟随掌指关节。
export function createHandReel({ models, scene, renderer, camera, caption, canvas, g, hearts = false }) {
  const actions = hearts ? HEART_ACTIONS : CUTE_ACTIONS;
  const settings = hearts ? [
    [3, "右", "#ffe0e3", "#aa3d58", "两只手，合成一颗心"],
    [2, "右", "#e4e4ff", "#734880", "小小的心，送给你"],
  ] : [
    [3, "右", "#ffe0df", "#ad4657", "两只小爪子轮流挠一挠"],
    [1, "左", "#dbe8ff", "#435d9e", "伸出小指，轻轻勾两下"],
    [2, "左", "#d6f0e3", "#316957", "五根手指像波浪一样起伏"],
  ];
  const times = actions.map(action => previewElapsed(action, 1));
  const lengths = times.map(t => Math.ceil(30 * (t + .24)));
  const soloFrames = lengths.reduce((a, b) => a + b);
  const frames = soloFrames + (hearts ? Math.max(...lengths) + 12 : 0);
  renderer.setSize(740, 740);
  camera.aspect = 1;
  camera.updateProjectionMatrix();
  const target = new Vector3();
  const other = new Vector3();

  function fill(x, y, w, h, r, color) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = color;
    g.fill();
  }

  function take(x, y, w, h, radius, color, distance) {
    camera.position.copy(target);
    camera.position.z += distance;
    camera.lookAt(target);
    renderer.render(scene, camera);
    g.save();
    const wash = g.createLinearGradient(0, y, 0, y + h);
    wash.addColorStop(0, color);
    wash.addColorStop(1, "#fff4eb");
    fill(x, y, w, h, radius, wash);
    g.clip();
    const size = Math.max(w, h);
    g.drawImage(renderer.domElement, x + (w - size) / 2, y + (h - size) / 2, size, size);
    g.restore();
  }

  function portrait(i, now, still, together = false) {
    const a = actions[i];
    const [model, hand, paper, ink, hint] = settings[i];
    const { mesh, secondary } = models[together && !still ? (i ? 0 : 1) : model];
    if (now === 0) secondary.reset();
    const elapsed = still ? times[i] * a.phase : Math.max(0, now / 30 - .12);
    const pose = samplePreviewPose(mesh, a, elapsed, elapsed + .6, times[i]);
    applyMotionPose(mesh, pose);
    if (!still) secondary.update(1 / 30, 1);
    scene.add(mesh);
    const x = 24 + 352 * i;
    target.set(0, hearts ? 11.95 : 11.6, 1.2);
    const left = 24 + 628 * i;
    if (together) take(left, 92, 604, 536, 32, paper, 28.6);
    else if (still) take(x, 89, 336, 360, 24, paper, 26.5);
    else take(28, 94, 686, 596, 34, paper, 29.2);
    mesh.skeleton.getBoneByName(hand + "中指１").getWorldPosition(target);
    let distance = 4.22;
    if (a.id === "doubleHeart") {
      mesh.skeleton.getBoneByName("左中指１").getWorldPosition(other);
      distance = Math.max(6.8, (target.distanceTo(other) + 2) / .45);
      target.lerp(other, .5);
      target.y += .24 * pose.gesture.weight;
    } else if (a.id === "singleHeart") {
      target.lerp(mesh.skeleton.getBoneByName("右人指先").getWorldPosition(other), .5 * pose.gesture.weight);
      target.y += .11 * pose.gesture.weight;
      distance = 5.55;
    }
    if (together) {
      fill(left + 378, 436, 242, 242, 121, "#fffaf6");
      take(left + 384, 442, 230, 230, 115, paper, distance);
      caption(a.name, left + 246, 687, 32, ink);
    } else if (still) {
      caption(a.name, x + 168, 497, 27, ink);
      take(x + 46, 528, 244, 244, 122, paper, 4.0);
    } else {
      take(792, 118, 412, 412, 206, paper, distance);
      caption(a.name, 998, 601, 38, ink);
      caption(hint, 998, 653, 23, "#694854");
    }
    scene.remove(mesh);
  }

  function frame(index, still = false) {
    const w = still && !hearts ? 352 * actions.length + 32 : 1280, h = still && !hearts ? 812 : 720;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fffaf6";
    g.fillRect(0, 0, w, h);
    caption(hearts ? "小菲的比心小剧场" : "小菲的手势小剧场", 36, 58, 34, "#4a2a3b", "left");
    if (hearts && (still || index >= soloFrames)) {
      caption("歪头   /   眨眼   /   比心", w - 35, 56, 22, "#994763", "right");
      actions.forEach((a, i) => {
        const delay = Math.round(30 * (times[0] * actions[0].phase - times[i] * a.phase));
        portrait(i, Math.max(0, index - soloFrames - delay), still, true);
      });
      return (still ? canvas.toDataURL() : canvas.toDataURL("image/jpeg", .96)).split(",")[1];
    }
    if (still) {
      caption("可爱手势   /   指尖特写", w - 35, 56, 22, "#994763", "right");
      actions.forEach((_, i) => portrait(i, 0, true));
      return canvas.toDataURL().split(",")[1];
    }
    let i = 0, local = index;
    while (i < lengths.length - 1 && local >= lengths[i]) local -= lengths[i++];
    portrait(i, local, false);
    caption("0" + (i + 1) + "   /   0" + actions.length, w - 38, 57, 23, settings[i][3], "right");
    lengths.forEach((length, j) => {
      const x = w - 156 + (j - actions.length) * 78;
      fill(x, 44, 68, 7, 4, "#ecdbdc");
      const progress = i === j ? local / (length - 1) : i > j ? 1 : 0;
      if (progress) fill(x, 44, 68 * progress, 7, 4, settings[i][3]);
    });
    return canvas.toDataURL("image/jpeg", .96).split(",")[1];
  }
  return { frames, frame };
}
