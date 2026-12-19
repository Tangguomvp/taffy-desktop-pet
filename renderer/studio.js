import * as THREE from "three";
import { ACTIONS, ACTION_GROUPS, HEART_ACTIONS, GESTURES, actionById } from "./actions.mjs";
import { pickByAliasPriority, setLegRig } from "./motion.mjs";
import { applyMotionPose, previewElapsed } from "./pose.mjs";
import { createSecondaryRig } from "./secondary.mjs";
import { samplePreviewPose } from "./preview-pose.mjs";
import { BASE_PMX, BUILTIN_OUTFITS, createWardrobe } from "./wardrobe.mjs";
import { loadModel, loadTexture } from "./model-loader.mjs";
import { createHandLenses } from "./hand-lenses.mjs";

const byId = id => document.getElementById(id);
const dressing = new URLSearchParams(location.search).get("mode") === "outfits";
const stage = byId("stage");
const pair = byId("pair");
const seek = byId("seek");
const list = byId("list");
const apply = byId("apply");
const importButton = byId("importOutfit");
const status = byId("status");
const group = byId("group");
const playlist = byId("playlist");
let series = ACTIONS;
let autoNext = false;

byId("title").textContent = dressing ? "换装预览" : "动作预览";
byId("hint").textContent = dressing ? "搭配动作试穿，确认后再换装。" : "连播只在预览窗口里生效。";
byId("pairLabel").textContent = dressing ? "试播动作" : "试穿服装";
apply.textContent = dressing ? "穿上这套" : "让小菲做这个";
importButton.hidden = !dressing;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
// 桌宠最后的透明合成直接输出线性色值。预览也按相同色值显示，避免浅色衣服过曝。
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.add(new THREE.AmbientLight(0xfff4ea, 0.95));
scene.add(new THREE.HemisphereLight(0xffe8d8, 0x7a5360, 1.25));
const key = new THREE.DirectionalLight(0xfff3e8, 1.7);
key.position.set(-6, 18, 14);
const rim = new THREE.DirectionalLight(0xffb7c8, 0.45);
rim.position.set(8, 10, -8);
scene.add(key, rim);
const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
let angle = 0;
let mesh, wardrobe, secondary;
let outfits = BUILTIN_OUTFITS.slice();
let outfit = outfits[0];
let action = ACTIONS[0];
let pending = null;
let time = 0, elapsed = 0, lastFrame = 0;
let playing = true;
let dirty = true;
const lenses = createHandLenses(stage, byId("detail"), () => { dirty = true; });
let speed = 1;
const swatches = {
  "1883": "#25283e", green: "#388061", sky: "#70b9e1", mist: "#8591ad", white: "#fffaf0",
  nurse: "linear-gradient(135deg,#202c53 65%,#cc3f46 65%)",
  outing: "linear-gradient(135deg,#296243 65%,#c9d7a7 65%)",
  maid: "linear-gradient(135deg,#282126 65%,#fff7e7 65%)",
  xmas: "linear-gradient(135deg,#c82233 65%,#ecbf76 65%)",
};

function fitCamera() {
  if (!mesh) return;
  // 使用静息状态的局部包围盒。旋转、换动作和重穿同一套时都不重新缩放。
  const box = mesh.boundingBox;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const half = Math.tan(camera.fov * Math.PI / 360);
  const dist = Math.max(size.y * 0.551, Math.max(size.x, size.z) * 0.60 / camera.aspect) / half;
  camera.position.set(center.x + Math.sin(angle) * dist, center.y + size.y * 0.035, center.z + Math.cos(angle) * dist);
  camera.lookAt(center.x, center.y, center.z);
  dirty = true;
}

function resize() {
  const width = Math.max(1, stage.clientWidth);
  const height = Math.max(1, stage.clientHeight);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  fitCamera();
}

function bind(model) {
  secondary?.reset();
  if (mesh) scene.remove(mesh);
  mesh = model;
  lenses.bind(mesh);
  scene.add(mesh);
  if (!mesh.boundingBox) mesh.computeBoundingBox();
  const bone = (...names) => pickByAliasPriority(mesh.skeleton.bones, names);
  const knee = bone("右ひざD", "右ひざ", "右膝", "RightKnee");
  const ankle = bone("右足首D", "右足首", "右脚踝", "RightAnkle");
  if (knee && ankle) setLegRig(knee.position.length(), ankle.position.length());
  secondary = createSecondaryRig(THREE, mesh);
  fitCamera();
}

function duration(spec) {
  // 待机与步行连续采样，进度条显示一个观察周期。
  if (spec.kind === "idle") return 6;
  if (spec.kind === "walk") return previewElapsed(spec, 1) * 2;
  return previewElapsed(spec, 1);
}

function updateSelection() {
  const selected = pending || outfit;
  for (const btn of list.children) {
    const active = btn.dataset.id === (dressing ? selected.id : action.id);
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  pair.value = dressing ? action.id : selected.id;
  byId("label").textContent = dressing ? outfit.name : action.name;
  status.textContent = pending ? "正在试穿…" : "拖动旋转 · 双击回正";
  apply.disabled = !wardrobe || Boolean(pending);
  dirty = true;
}

function buildChoices() {
  const items = dressing ? outfits : series;
  list.replaceChildren();
  byId("count").textContent = items.length + (dressing ? " 套" : " 项");
  items.forEach(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = item.id;
    const mark = document.createElement("span");
    mark.setAttribute("aria-hidden", "true");
    if (dressing) {
      mark.className = "swatch";
      mark.style.setProperty("--sample", swatches[item.id] || "#dcada4");
    } else {
      mark.className = "number";
      // 以全部动作的序号为准，切换分类时同一个动作始终显示同一编号。
      mark.textContent = String(ACTIONS.indexOf(item) + 1).padStart(2, "0");
    }
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.name;
    const meta = document.createElement("small");
    meta.textContent = dressing ? (item.imported ? "导入" : "") :
      (["idle", "walk"].includes(item.kind) ? "循环" : duration(item).toFixed(2).replace(/0$/, "") + " s");
    button.append(mark, name, meta);
    button.addEventListener("click", () => dressing ? tryOn(item) : chooseAction(item));
    list.appendChild(button);
  });
  pair.replaceChildren();
  if (dressing) {
    for (const section of ACTION_GROUPS.slice(2)) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = section.name;
      for (const item of section.items) optgroup.append(new Option(item.id === "walk" ? "走动" : item.name, item.id));
      pair.append(optgroup);
    }
  } else {
    for (const item of outfits) pair.add(new Option(item.name, item.id));
  }
  pair.disabled = false;
  updateSelection();
}

async function tryOn(item) {
  if (!item || !wardrobe) return;
  pending = item;
  updateSelection();
  try {
    if (!await wardrobe.wear(item)) return;
    outfit = item;
    pending = null;
    updateSelection();
  } catch (error) {
    console.error(error);
    pending = null;
    updateSelection();
    status.textContent = "试穿失败，已保留原来的服装";
  }
}

function setPlaying(value) {
  playing = value;
  lastFrame = 0;
  byId("playIcon").toggleAttribute("hidden", playing);
  byId("pauseIcon").toggleAttribute("hidden", !playing);
  byId("play").title = playing ? "暂停" : "继续播放";
  byId("play").setAttribute("aria-label", byId("play").title);
  dirty = true;
}

function chooseAction(item, automatic = false) {
  if (!item) return;
  action = item;
  elapsed = 0;
  if (!automatic) secondary?.reset();
  setPlaying(true);
  updateSelection();
  if (!dressing) list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
}

if (!dressing) {
  for (const section of ACTION_GROUPS) {
    group.add(new Option(section.name + " · " + section.items.length, section.id));
  }
  group.addEventListener("change", () => {
    series = ACTION_GROUPS.find(g => g.id === group.value).items;
    buildChoices();
    chooseAction(series.includes(action) ? action : series[0]);
  });
  playlist.addEventListener("click", () => {
    autoNext = !autoNext;
    playlist.setAttribute("aria-pressed", String(autoNext));
    if (autoNext) setPlaying(true);
  });
}

pair.addEventListener("change", () => {
  if (dressing) chooseAction(actionById(pair.value));
  else tryOn(outfits.find(o => o.id === pair.value));
});
byId("play").addEventListener("click", () => setPlaying(!playing));
byId("speed").addEventListener("change", event => { speed = Number(event.target.value); });
seek.addEventListener("input", () => {
  setPlaying(false);
  elapsed = Number(seek.value) / 1000 * duration(action);
  time = elapsed;
  secondary?.reset();
});

function front() { angle = 0; fitCamera(); }
let drag;
byId("front").addEventListener("click", front);
stage.addEventListener("dblclick", front);
stage.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  stage.setPointerCapture(event.pointerId);
  drag = { x: event.clientX, angle };
});
stage.addEventListener("pointermove", event => {
  if (!drag || !stage.hasPointerCapture(event.pointerId)) return;
  angle = drag.angle - (event.clientX - drag.x) * Math.PI * 2 / stage.clientWidth;
  fitCamera();
});
stage.addEventListener("lostpointercapture", () => { drag = null; });
stage.addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
  event.preventDefault();
  angle = event.key === "Home" ? 0 : angle + (event.key === "ArrowRight" ? -1 : 1) * Math.PI / 12;
  fitCamera();
});

function render(now) {
  requestAnimationFrame(render);
  if (!mesh || (!playing && !dirty)) return;
  const dt = playing && lastFrame ? Math.min((now - lastFrame) / 1000, 0.1) * speed : 0;
  lastFrame = now;
  let span = duration(action);
  if (playing) {
    elapsed += dt;
    if (elapsed >= span && autoNext) {
      chooseAction(series[(series.indexOf(action) + 1) % series.length], true);
      span = duration(action);
    } else if (elapsed >= span) elapsed %= span;
  }
  time += dt;
  const pose = samplePreviewPose(mesh, action, elapsed, time, span);
  applyMotionPose(mesh, pose);
  if (dt > 0) secondary.update(dt, action.kind === "spin" ? 0.35 : 1);
  const framing = HEART_ACTIONS.includes(action) ? action.id : GESTURES[action.gesture]?.arms;
  lenses.draw(renderer, scene, camera, framing, pose.gesture.weight);
  renderer.render(scene, camera);
  seek.value = Math.round(elapsed / span * 1000);
  byId("time").textContent = elapsed.toFixed(1) + " / " + span.toFixed(1) + " s";
  dirty = false;
}

apply.addEventListener("click", () => {
  if (!window.pet || pending) return;
  if (dressing) {
    window.pet.studioApplyOutfit(outfit.id);
    status.textContent = "已发送换装请求";
  } else {
    window.pet.studioPlayAction(action.id);
    status.textContent = "已发送动作请求";
  }
});

async function refreshOutfits() {
  const items = BUILTIN_OUTFITS.slice();
  try {
    const extras = await window.pet?.listOutfits?.();
    for (const item of extras || []) {
      if (!item?.id || !item.pmxUrl || items.some(o => o.id === item.id)) continue;
      items.push({ ...item, name: item.name || item.id });
    }
  } catch (error) { console.warn(error); }
  outfits = items;
  buildChoices();
}

importButton.addEventListener("click", async () => {
  if (!window.pet?.importOutfit) return;
  try {
    const result = await window.pet.importOutfit();
    if (!result || result.error === "cancel") return;
    if (!result.ok) {
      status.textContent = result.error === "no-pmx" ? "文件夹里没有 PMX" : "导入失败";
      return;
    }
    await refreshOutfits();
    await tryOn(outfits.find(o => o.id === result.outfit?.id));
    list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  } catch (error) {
    console.error(error);
    status.textContent = "导入失败";
  }
});

async function start() {
  const base = await loadModel(BASE_PMX);
  bind(base);
  wardrobe = createWardrobe({ base, loadModel, loadTexture, bind });
  resize();
  window.addEventListener("resize", resize);
  await refreshOutfits();
  byId("actionTools").hidden = dressing;
  let saved;
  try { saved = localStorage.getItem("taffy-outfit"); } catch {}
  requestAnimationFrame(render);
  if (saved && saved !== outfit.id) await tryOn(outfits.find(o => o.id === saved));
  list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  // 在另一窗口换装后，动作预览也跟随桌宠。
  if (!dressing) window.addEventListener("storage", async event => {
    if (event.key !== "taffy-outfit" || !event.newValue) return;
    if (!outfits.some(o => o.id === event.newValue)) await refreshOutfits();
    await tryOn(outfits.find(o => o.id === event.newValue));
  });
}

start().catch(error => {
  console.error(error);
  status.textContent = "模型加载失败，请检查本地模型与贴图";
});
