import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BufferGeometry, Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { refineHandSurface } from "../renderer/hand-surface.mjs";

// 解析真实 PMX，测试时只跳过依赖 DOM 的贴图加载。
function loadBase() {
  const bytes = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
  const data = new Parser().parsePmx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), true);
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => [];
  return builder.build(data, "");
}

test("无手骨的模型保留原始网格", () => {
  const geometry = new BufferGeometry();
  assert.equal(refineHandSurface(null), null);
  assert.equal(refineHandSurface({ geometry }), null);
  assert.deepEqual(geometry.attributes, {});
});

test("1883 手部只细分一次，手腕连接、材质和表情保持完整", () => {
  const mesh = loadBase();
  const g = mesh.geometry;
  const before = { ...g.attributes };
  const count = before.position.count;
  const index = g.index.array;
  const groups = g.groups.map(g => ({ ...g }));
  const morphs = g.morphAttributes.position;
  const hand = new Set();
  for (let i = 0; i < count; i++) {
    for (let j = i * 4; j < i * 4 + 4; j++) {
      const name = mesh.skeleton.bones[before.skinIndex.array[j]]?.name;
      if (before.skinWeight.array[j] > 0 && /^[左右](手首|手先|.指)/.test(name)) hand.add(i);
    }
  }
  const first = hand.values().next().value;
  const x = morphs[0].getX(first);
  morphs[0].setX(first, x + 0.1);
  assert.equal(refineHandSurface(mesh), null, "有单独手部变形的外部模型应跳过");
  assert.equal(g.index.array, index);
  morphs[0].setX(first, x);

  const ids = refineHandSurface(mesh);
  const { position, normal, skinIndex, skinWeight, uv } = g.attributes;
  assert.equal(refineHandSurface(mesh), ids);
  assert.equal(ids.length, hand.size + position.count - count);
  assert.ok(position.count > count && position.count < count * 1.1);
  assert.ok(g.index.count > index.length + 5000 * 3);
  assert.equal(g.groups.length, groups.length);
  for (let j = 1; j < groups.length; j++) {
    const a = groups[j], b = g.groups[j];
    assert.equal(a.materialIndex, b.materialIndex);
    assert.deepEqual(index.subarray(a.start, a.start + a.count), g.index.array.subarray(b.start, b.start + b.count));
  }

  const fixed = new Set();
  for (let k = 0; k < groups[0].count; k += 3) {
    const tri = [index[k], index[k + 1], index[k + 2]];
    if (!tri.every(i => hand.has(i))) for (const i of tri) if (hand.has(i)) fixed.add(i);
  }
  assert.ok(fixed.size >= 30);
  for (const [key, attr] of Object.entries(g.attributes)) {
    assert.equal(attr.count, position.count);
    const width = attr.itemSize;
    for (let i = 0; i < count; i++) {
      if (key !== "uv" && hand.has(i) && !fixed.has(i)) continue;
      for (let k = i * width; k < (i + 1) * width; k++) {
        if (before[key].array[k] !== attr.array[k]) assert.fail(key + " 不该改变顶点 " + i);
      }
    }
  }
  for (let j = 0; j < morphs.length; j++) {
    const src = morphs[j], dst = g.morphAttributes.position[j];
    assert.equal(src.name, dst.name);
    assert.equal(dst.count, position.count);
    for (let k = 0; k < src.array.length; k++) {
      if (src.array[k] - before.position.array[k] !== dst.array[k] - position.array[k]) {
        assert.fail("顶点变形偏移改变 " + src.name);
      }
    }
    assert.deepEqual(dst.array.subarray(3 * count), position.array.subarray(3 * count));
  }

  const seams = new Map(), edges = new Map();
  let duplicates = 0;
  for (const i of ids) {
    const key = new Vector3().fromBufferAttribute(position, i).toArray().join(",");
    assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal, i).length() - 1) < 1e-4);
    assert.ok(Number.isFinite(uv.getX(i) + uv.getY(i)));
    let sum = 0;
    for (let j = i * 4; j < i * 4 + 4; j++) {
      if (skinWeight.array[j] > 0) assert.ok(mesh.skeleton.bones[skinIndex.array[j]]);
      sum += skinWeight.array[j];
    }
    assert.ok(Math.abs(sum - 1) < 1e-5);
    if (seams.has(key)) {
      const other = seams.get(key);
      duplicates++;
      for (const attr of [normal, skinIndex, skinWeight]) {
        const n = attr.itemSize;
        assert.deepEqual(attr.array.subarray(i * n, (i + 1) * n), attr.array.subarray(other * n, (other + 1) * n));
      }
    } else seams.set(key, i);
    edges.set(i, seams.get(key));
  }
  assert.ok(duplicates > 200);

  // 把 UV 缝相同位置的点视为同一点，验证除了手腕再没有悬挂边。
  const incidence = new Map();
  for (let k = 0; k < g.groups[0].count; k += 3) {
    const tri = [0, 1, 2].map(d => edges.get(g.index.array[k + d]));
    if (tri.includes(undefined)) continue;
    for (let j = 0; j < 3; j++) {
      const a = tri[j], b = tri[(j + 1) % 3];
      assert.notEqual(a, b);
      const key = Math.min(a, b) * position.count + Math.max(a, b);
      incidence.set(key, (incidence.get(key) || 0) + 1);
    }
  }
  assert.equal([...incidence.values()].filter(n => n === 1).length, 30);
  assert.ok([...incidence.values()].every(n => n <= 2));
});
