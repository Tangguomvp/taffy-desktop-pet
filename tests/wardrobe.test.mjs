import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_OUTFITS, createWardrobe } from "../renderer/wardrobe.mjs";

const get = id => BUILTIN_OUTFITS.find(item => item.id === id);
function setup(loadModel, loadTexture) {
  const original = { flipY: false, colorSpace: "srgb", wrapS: 1000, wrapT: 1000 };
  const cloth = { map: original, userData: { MMD: { mapFileName: "tex/cloth.webp" } } };
  const base = { material: [cloth, { map: { image: { src: "hair.webp" } } }] };
  const scene = [];
  const wardrobe = createWardrobe({
    base, loadModel, loadTexture,
    bind: (obj, key) => scene.push(key),
  });
  return { scene, wardrobe, original, cloth };
}

test("原始 PNG 模型与压缩 WebP 模型都能找到四套换色贴图", async () => {
  for (const ext of ["png", "webp"]) {
    const urls = [];
    const { wardrobe, cloth } = setup(null, async url => { urls.push(url); return {}; });
    cloth.userData.MMD.mapFileName = "tex/cloth." + ext;
    for (const id of ["green","mist","sky","white"]) {
      assert.ok(await wardrobe.wear(get(id)));
      assert.ok(urls.at(-1).endsWith("/outfits/" + id + "." + ext));
    }
  }
});

test("快速切换时慢模型不能盖掉最后一套，重复请求只解析一次", async () => {
  const load = Promise.withResolvers();
  let calls = 0;
  const { wardrobe, scene } = setup(() => { calls++; return load.promise; });
  const a = wardrobe.wear(get("maid"));
  const b = wardrobe.wear(get("maid"));
  assert.ok(await wardrobe.wear(get("1883")));
  load.resolve({});
  assert.deepEqual(await Promise.all([a, b]), [false, false]);
  assert.deepEqual(scene, []);
  await wardrobe.wear(get("maid"));
  assert.deepEqual(scene, ["maid"]);
  assert.equal(calls, 1);
});

test("新配色准备好再切回基础模型，保持 PMX 的贴图方向，能恢复原版", async () => {
  const load = Promise.withResolvers();
  const { wardrobe, scene, original, cloth } = setup(async () => ({}), () => load.promise);
  await wardrobe.wear(get("outing"));
  const green = wardrobe.wear(get("green"));
  await Promise.resolve();
  assert.deepEqual(scene, ["outing"]);
  const tex = { flipY: true };
  load.resolve(tex);
  assert.ok(await green);
  assert.equal(cloth.map, tex);
  assert.equal(tex.flipY, false);
  assert.equal(tex.wrapS, original.wrapS);
  assert.equal(tex.colorSpace, original.colorSpace);
  assert.deepEqual(scene, ["outing", "1883"]);
  await wardrobe.wear(get("1883"));
  assert.equal(cloth.map, original);
});

test("旧贴图即使最后返回也不能覆盖新贴图", async () => {
  const slow = Promise.withResolvers();
  const sky = {};
  const { wardrobe, cloth } = setup(null, url => url.endsWith("sky.webp") ? sky : slow.promise);
  const mist = wardrobe.wear(get("mist"));
  await Promise.resolve();
  await wardrobe.wear(get("sky"));
  slow.resolve({});
  assert.equal(await mist, false);
  assert.equal(cloth.map, sky);
});

test("贴图失败保留原套装，重试能重新加载", async () => {
  let calls = 0;
  const { wardrobe, scene } = setup(async () => ({}), async () => {
    if (!calls++) throw Error("missing map");
    return {};
  });
  await wardrobe.wear(get("xmas"));
  await assert.rejects(wardrobe.wear(get("white")), /missing map/);
  assert.deepEqual(scene, ["xmas"]);
  assert.ok(await wardrobe.wear(get("white")));
  assert.deepEqual(scene, ["xmas", "1883"]);
});
