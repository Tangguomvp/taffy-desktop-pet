// 两个预览入口和桌宠共用同一份清单及贴图规则。
export const BUILTIN_OUTFITS = [
  { id: "1883", name: "1883 藏青", file: null, emotion: "happy", line: "王牌发明家套装，经典永雏喵！" },
  { id: "green", name: "四叶草绿", file: "outfits/green.webp", emotion: "happy", line: "四叶草配色，幸运加一百分喵！" },
  { id: "sky", name: "晴空蓝", file: "outfits/sky.webp", emotion: "smile", line: "晴空蓝发明家，今天去兜风喵！" },
  { id: "mist", name: "雾蓝", file: "outfits/mist.webp", emotion: "wink", line: "雾蓝套装，神秘发明家上线喵。" },
  { id: "white", name: "纯白礼服", file: "outfits/white.webp", emotion: "blush", line: "纯白礼服，塔菲也会认真打扮喵。" },
  { id: "nurse", name: "JK 水手服", pmx: "nurse", emotion: "smile", line: "保健委员水手服，今天也元气满满喵！" },
  { id: "outing", name: "JSK 郊游裙", pmx: "outing", emotion: "love", line: "洛丽塔背带裙，今天去野餐喵！" },
  { id: "maid", name: "洛丽塔女仆", pmx: "maid", emotion: "wink", line: "蓬裙女仆来上工，红茶还是布丁喵？" },
  { id: "xmas", name: "洛丽塔圣诞", pmx: "xmas", emotion: "star", line: "圣诞蓬裙限定，有礼物给雏草姬喵。" },
];

export const BASE_PMX = new URL("../models/taffy1883/taffy.pmx", import.meta.url).href;

function cached(cache, key, load) {
  if (!cache.has(key)) {
    const task = Promise.resolve().then(load);
    cache.set(key, task);
    task.catch(() => {
      if (cache.get(key) === task) cache.delete(key);
    });
  }
  return cache.get(key);
}

export function clothMaterials(mesh) {
  const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return list.filter(m => /cloth/i.test(m?.userData?.MMD?.mapFileName || m?.map?.image?.src || ""));
}

// 先把模型、贴图全部准备好，再一次性切换。较早的请求可以填缓存，不能改场景和当前选择。
export function createWardrobe({ base, loadModel, loadTexture, bind }) {
  const models = new Map([["1883", Promise.resolve(base)]]);
  const textures = new Map();
  const originals = clothMaterials(base).map(mat => ({ mat, map: mat.map }));
  let ticket = 0;
  let current = base;
  return {
    cancel() { ticket++; },
    forget(url) { models.delete(url); },
    async wear(outfit) {
      const id = ++ticket;
      const key = outfit.pmxUrl || outfit.pmx || "1883";
      try {
        const model = await cached(models, key, () => {
          const url = outfit.pmxUrl || new URL("../models/pmx/" + outfit.pmx + "/taffy.pmx", import.meta.url).href;
          return loadModel(url);
        });
        if (id !== ticket) return false;
        if (model === base) {
          let texture = null;
          if (outfit.file) {
            const reference = originals[0]?.map;
            if (!reference) throw new Error("缺少基础衣服贴图");
            texture = await cached(textures, outfit.file, async () => {
              // 仓库中的原贴图是 PNG，压缩版是 WebP。优先识别基础模型的贴图格式。
              const src = originals[0].mat.userData?.MMD?.mapFileName || reference.image?.src || "";
              const file = /\.png(?:[?#]|$)/i.test(src) ? outfit.file.replace(/\.webp$/, ".png") : outfit.file;
              const url = new URL("../models/taffy1883/tex/" + file, import.meta.url).href;
              const tex = await loadTexture(url);
              for (const prop of ["colorSpace", "wrapS", "wrapT", "flipY", "minFilter", "magFilter"]) {
                tex[prop] = reference[prop];
              }
              tex.needsUpdate = true;
              return tex;
            });
          }
          if (id !== ticket) return false;
          for (const { mat, map } of originals) {
            mat.map = texture || map;
          }
        }
        if (model !== current) {
          bind(model, key);
          current = model;
        }
        return true;
      } catch (error) {
        if (id === ticket) throw error;
        return false;
      }
    },
  };
}
