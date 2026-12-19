import * as THREE from "three";
import { MMDLoader } from "three/addons/loaders/MMDLoader.js";
import { refineHandSurface } from "./hand-surface.mjs";
import { shadeHands } from "./hand-shading.mjs";

// 与桌宠初始模型共用。每套模型只在解析完成时处理一次，换装复用缓存。
export function prepareHands(mesh) {
  const vertices = refineHandSurface(mesh);
  if (vertices?.length) shadeHands(mesh, vertices);
  return mesh;
}

// MMDLoader 的 onLoad 只代表网格已解析。每套衣服用独立的 manager 等待它自己的贴图完成。
export function loadModel(url) {
  const manager = new THREE.LoadingManager();
  return new Promise((resolve, reject) => {
    let mesh;
    manager.onLoad = () => {
      if (!mesh) return reject(new Error("模型未解析完成"));
      try { resolve(prepareHands(mesh)); } catch (error) { reject(error); }
    };
    manager.onError = file => reject(new Error("资源加载失败 " + file));
    new MMDLoader(manager).load(url, object => { mesh = object; }, undefined, reject);
  });
}

export const loadTexture = url => new THREE.TextureLoader().loadAsync(url);
