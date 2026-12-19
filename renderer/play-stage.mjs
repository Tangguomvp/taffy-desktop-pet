import * as THREE from "three";
import { actionById, GESTURE_TARGETS } from "./actions.mjs";
import { pickByAliasPriority, setLegRig } from "./motion.mjs";
import { applyMotionPose, previewElapsed } from "./pose.mjs";
import { samplePreviewPose } from "./preview-pose.mjs";
import { createSecondaryRig } from "./secondary.mjs";
import { BASE_PMX, BUILTIN_OUTFITS, createWardrobe } from "./wardrobe.mjs";
import { loadModel, loadTexture } from "./model-loader.mjs";

const signs = new Map([["rock", "fist"], ["paper", "open"], ["scissors", "peace"]]);
const idle = actionById("idle");
const reveal = { ...actionById("peace"), emotion: "smile" };

// 进度由小游戏控制。猜拳共用剪刀手的肩颈曲线，手腕和五指交给同一套 IK，
// 在中间半段定住手势，保留呼吸、头发摆动和表情。
export function samplePlayPose(mesh, id, phase, time) {
  const shape = signs.get(id);
  const action = shape ? reveal : actionById(id) || idle;
  let p = phase;
  if (shape) {
    if (phase < 0.25) p = 2 * phase;
    else if (phase > 0.75) p = 2 * phase - 1;
    else p = 0.5;
  }
  const span = previewElapsed(action, 1);
  const pose = samplePreviewPose(mesh, action, p * span, time, span);
  if (shape) {
    const g = pose.gesture;
    // 猜拳会停在举手的瞬间。让眼睛按游戏时间眨一下，不随手势定格。
    const wink = mesh.morphTargetDictionary?.["ウィンク"];
    if (wink != null && mesh.morphTargetInfluences) {
      const t = Math.min(1, Math.abs(phase - .36) / .113);
      mesh.morphTargetInfluences[wink] = (g.wink || 0) * (1 - t * t * (3 - 2 * t));
    }
    pose.gestureName = "";
    pose.spec = { ...action, hands: {
      R: GESTURE_TARGETS.peace.R, palmR: GESTURE_TARGETS.peace.palm, handShapeR: shape,
      elbowDirR: GESTURE_TARGETS.peace.elbowDirR,
      finger: { x: -.05, y: 1, z: .38 },
    } };
    pose.body = { ...pose.body, handW: g.weight, handDX: g.targetXOffset,
      handDY: g.targetYOffset, handDZ: g.targetZOffset };
  }
  return pose;
}

export async function createPlayStage(root, { onPet, followPointer = () => true } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const canvas = renderer.domElement;
  const room = document.createElement("div");
  room.className = "play-stage-room";
  room.setAttribute("aria-hidden", "true");
  canvas.className = "play-stage-model";
  room.append(canvas);
  root.prepend(room);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
  const key = new THREE.DirectionalLight(0xfff3e8, 1.7);
  const rim = new THREE.DirectionalLight(0xffb7c8, 0.45);
  key.position.set(-6, 18, 14);
  rim.position.set(8, 10, -8);
  scene.add(key, rim, new THREE.AmbientLight(0xfff4ea, 0.95),
    new THREE.HemisphereLight(0xffe8d8, 0x7a5360, 1.25));

  const events = new AbortController();
  const options = { signal: events.signal };
  const resources = new Set();
  const sizes = new ResizeObserver(resize);
  let mesh, neck, secondary, wardrobe, action;
  let frame, last = 0, time = 0, blinkAt = 1.9;
  let aimX = 0, aimY = 0, pitch = 0, yaw = 0;
  let outfitRequest = 0, disposed = false;

  // 衣柜会缓存多套模型。也要回收已换下的贴图，以及关闭窗口后才加载好的资源。
  function track(resource) {
    if (disposed) resource.dispose();
    else resources.add(resource);
    return resource;
  }

  async function model(url) {
    const object = await loadModel(url);
    track(object.geometry);
    track(object.skeleton);
    for (const material of [object.material].flat()) {
      track(material);
      for (const value of Object.values(material)) if (value?.isTexture) track(value);
    }
    return object;
  }

  function resize() {
    const w = Math.max(1, room.clientWidth);
    const h = Math.max(1, room.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!mesh) return;
    // 以脚底为锚，缩放窗口和换装时保持在地毯中心。
    const box = mesh.boundingBox;
    const center = box.getCenter(new THREE.Vector3());
    const height = (box.max.y - box.min.y) / 0.70;
    const distance = height / (2 * Math.tan(camera.fov * Math.PI / 360));
    camera.position.set(center.x, box.min.y + height * 0.34, center.z + distance);
    camera.lookAt(center.x, camera.position.y, center.z);
  }

  function bind(object) {
    secondary?.reset();
    if (mesh) scene.remove(mesh);
    mesh = object;
    scene.add(mesh);
    if (!mesh.boundingBox) mesh.computeBoundingBox();
    const bone = (...names) => pickByAliasPriority(mesh.skeleton.bones, names);
    const knee = bone("右ひざD", "右ひざ", "右膝", "RightKnee");
    const ankle = bone("右足首D", "右足首", "右脚踝", "RightAnkle");
    neck = bone("首", "脖子", "Neck", "neck");
    if (knee && ankle) setLegRig(knee.position.length(), ankle.position.length());
    secondary = createSecondaryRig(THREE, mesh);
    resize();
  }

  async function syncOutfit() {
    const request = ++outfitRequest;
    wardrobe.cancel();
    try {
      const id = localStorage.getItem("taffy-outfit") || "1883";
      const choice = BUILTIN_OUTFITS.find(o => o.id === id) ||
        (await window.pet?.listOutfits?.())?.find(o => o.id === id && o.pmxUrl);
      if (!disposed && request === outfitRequest) await wardrobe.wear(choice || BUILTIN_OUTFITS[0]);
    } catch (error) {
      console.warn("游乐屋换装失败", error);
    }
  }

  function play(id, seconds) {
    const spec = signs.has(id) ? reveal : actionById(id);
    const span = previewElapsed(spec, 1);
    const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : span;
    action = span ? { id, start: performance.now(), duration: duration * 1000 } : null;
  }

  function follow(event) {
    const rect = canvas.getBoundingClientRect();
    const clamp = value => THREE.MathUtils.clamp(value, -1, 1);
    aimY = clamp((event.clientX - rect.left) / rect.width * 2 - 1) * 0.20;
    aimX = clamp((event.clientY - rect.top) / rect.height * 2 - 0.65) * 0.09;
  }

  function resetLook() {
    aimX = aimY = 0;
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (document.hidden || now - last < (action ? 15 : 32)) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    const phase = action ? Math.max(0, (now - action.start) / action.duration) : 0;
    if (phase >= 1) action = null;
    const pose = samplePlayPose(mesh, action?.id || "idle", action ? phase : 0, time);
    const ease = 1 - Math.exp(-dt * 8);
    const looking = !action && followPointer();
    pitch += ((looking ? aimX : 0) - pitch) * ease;
    yaw += ((looking ? aimY : 0) - yaw) * ease;
    pose.look = { x: pitch, y: yaw };
    if (!action && time >= blinkAt) {
      const p = (time - blinkAt) / 0.19;
      if (p >= 1) blinkAt = time + 2.1 + Math.random() * 2.9;
      else for (const name of ["まばたき", "眨眼", "blink"]) {
        const index = mesh.morphTargetDictionary?.[name];
        if (index != null) mesh.morphTargetInfluences[index] = Math.sin(p * Math.PI);
      }
    }
    applyMotionPose(mesh, pose);
    secondary.update(dt, pose.spec.kind === "spin" ? 0.35 : 1);
    renderer.render(scene, camera);
  }

  function hitTest(clientX, clientY) {
    if (!mesh || disposed) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return null;
    // 只在点击或投喂时读取一个像素，忽略头发间、手臂旁和透明贴图上的空隙。
    const gl = renderer.getContext();
    const pixel = new Uint8Array(4);
    renderer.render(scene, camera);
    gl.readPixels(Math.floor(x * canvas.width), canvas.height - 1 - Math.floor(y * canvas.height),
      1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (pixel[3] < 32) return null;
    const split = neck ? (1 - neck.getWorldPosition(new THREE.Vector3()).project(camera).y) / 2 : 0.40;
    return y < split ? "head" : "body";
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    wardrobe?.cancel();
    events.abort();
    cancelAnimationFrame(frame);
    sizes.disconnect();
    secondary?.reset();
    for (const resource of resources) resource.dispose();
    resources.clear();
    scene.clear();
    mesh = neck = secondary = wardrobe = null;
    renderer.dispose();
    room.remove();
  }

  window.addEventListener("pagehide", destroy, options);
  try {
    const base = await model(BASE_PMX);
    if (!disposed) {
      bind(base);
      wardrobe = createWardrobe({ base, bind, loadModel: model, loadTexture: async url => track(await loadTexture(url)) });
      window.addEventListener("storage", event => {
        if (!event.key || event.key === "taffy-outfit") syncOutfit();
      }, options);
      window.addEventListener("pointermove", follow, options);
      window.addEventListener("blur", resetLook, options);
      document.documentElement.addEventListener("pointerleave", resetLook, options);
      canvas.addEventListener("click", event => {
        const zone = hitTest(event.clientX, event.clientY);
        if (zone) onPet?.(zone);
      }, options);
      sizes.observe(room);
      frame = requestAnimationFrame(tick);
      await syncOutfit();
    }
  } catch (error) {
    destroy();
    throw error;
  }
  return { play, hitTest, destroy };
}
