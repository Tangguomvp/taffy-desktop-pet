import * as THREE from "three";

// 与全身预览共用同一帧骨骼和 WebGL 上下文。特写关闭时不额外绘制。
export function createHandLenses(stage, toggle, refresh) {
  const lens = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  const focus = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const other = new THREE.Vector3();
  let indexTip;
  let enabled = false;
  let active = "both";
  const hands = ["R", "L"].map(side => {
    const prefix = side === "R" ? "右" : "左";
    const view = document.createElement("figure");
    view.className = "hand-lens";
    view.dataset.side = side;
    view.hidden = true;
    const canvas = document.createElement("canvas");
    const label = document.createElement("figcaption");
    label.textContent = prefix + "手";
    view.append(canvas, label);
    stage.append(view);
    return { prefix, view, label, canvas, ctx: canvas.getContext("2d"), bone: null };
  });

  function showHands() {
    toggle.setAttribute("aria-pressed", String(enabled));
    const joined = active === "doubleHeart" && hands.every(h => h.bone);
    for (const hand of hands) {
      const involved = active === "both" || (active === "doubleHeart" && !joined) ||
        (active === "left" ? hand.prefix === "左" : hand.prefix === "右");
      hand.view.hidden = !enabled || !hand.bone || !involved;
      hand.label.textContent = joined ? "双手" : hand.prefix + "手";
    }
  }
  toggle.addEventListener("click", () => {
    enabled = !enabled;
    showHands();
    refresh();
  });

  function bind(mesh) {
    indexTip = mesh.skeleton.getBoneByName("右人指先") || mesh.skeleton.getBoneByName("右人指３");
    for (const hand of hands) {
      hand.bone = ["中指１", "中指1", "手先"].map(name =>
        mesh.skeleton.getBoneByName(hand.prefix + name)).find(Boolean);
    }
    toggle.disabled = hands.every(h => !h.bone);
    showHands();
  }

  function draw(renderer, scene, camera, arms = "both", weight = 0) {
    if (active !== arms) {
      active = arms;
      showHands();
    }
    if (!enabled || toggle.disabled) return;
    const source = renderer.domElement;
    const dpr = renderer.getPixelRatio();
    const pixels = Math.min(336, source.width, source.height);
    const size = pixels / dpr;
    camera.getWorldDirection(direction);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, size, size);
    renderer.setViewport(0, 0, size, size);
    try {
      for (const { view, bone, canvas, ctx } of hands) {
        if (view.hidden) continue;
        if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
        bone.getWorldPosition(focus);
        let distance = 4.6;
        // 合心时一起取景，分开时随双手间距拉远。单手时给指尖上方的小心心留白。
        if (active === "doubleHeart" && hands[0].bone && hands[1].bone) {
          hands[1].bone.getWorldPosition(other);
          distance = Math.max(7, (focus.distanceTo(other) + 2.1) / .46);
          focus.lerp(other, .5);
          focus.y += .22 * weight;
        } else if (active === "singleHeart" && indexTip) {
          focus.lerp(indexTip.getWorldPosition(other), .48 * weight);
          focus.y += .12 * weight;
          distance += 1.35 * weight;
        }
        lens.position.copy(focus).addScaledVector(direction, -distance);
        lens.quaternion.copy(camera.quaternion);
        renderer.render(scene, lens);
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(source, 0, source.height - pixels, pixels, pixels, 0, 0, pixels, pixels);
      }
    } finally {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, source.width / dpr, source.height / dpr);
    }
  }
  return { bind, draw };
}
