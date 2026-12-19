import { BufferAttribute, Vector3 } from "three";

// 1883 和四套独立服装共用手部拓扑。按骨骼权重定位，不依赖服装材质顺序和顶点编号。
// 接缝两侧的 UV 必须分开，空间位置、法线和骨骼权重则必须完全一致。
const refined = new WeakMap();
const edgeKey = (a, b, stride) => Math.min(a, b) * stride + Math.max(a, b);

function handPatch(mesh, geometry) {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const mask = mesh.skeleton.bones.map(b => /^[左右](?:手首|手先|[人中薬小親]指[０-３])$/.test(b.name));
  if (mask.filter(Boolean).length !== 34) return null;
  const lookup = new Map(), points = [], vertices = new Map();
  for (let i = 0; i < position.count; i++) {
    const k = i * 4;
    let belongs = false;
    for (let j = k; j < k + 4; j++) {
      if (mask[skinIndex.array[j]] && skinWeight.array[j] > 0) belongs = true;
    }
    if (!belongs) continue;
    const p = new Vector3().fromBufferAttribute(position, i);
    const key = p.toArray().join(",");
    let v = lookup.get(key);
    if (!v) {
      v = { i, p, ring: new Set(), rim: false, normal: new Vector3() };
      lookup.set(key, v);
      points.push(v);
    }
    vertices.set(i, v);
  }

  // 每只手有 499 个空间点、638 个含 UV 缝的顶点。其他导入模型继续用原始网格。
  if (points.length !== 998 || vertices.size !== 1276) return null;
  const group = geometry.groups.find(g => {
    for (let k = g.start; k < g.start + g.count; k++) {
      if (vertices.has(geometry.index.array[k])) return true;
    }
    return false;
  });
  if (!group) return null;
  const edges = new Map(), faces = new Map();
  const connect = (v, w, opposite) => {
    const key = edgeKey(v.i, w.i, position.count);
    let edge = edges.get(key);
    if (!edge) {
      edge = { v, w, opposite: [] };
      edges.set(key, edge);
      v.ring.add(w);
      w.ring.add(v);
    }
    edge.opposite.push(opposite);
    return edge;
  };
  const index = geometry.index.array;
  for (let k = group.start; k < group.start + group.count; k += 3) {
    const a = vertices.get(index[k]), b = vertices.get(index[k + 1]), c = vertices.get(index[k + 2]);
    if (!a || !b || !c) continue;
    faces.set(k, [connect(a, b, c), connect(b, c, a), connect(c, a, b)]);
  }
  let boundary = 0;
  for (const e of edges.values()) {
    if (e.opposite.length === 1) {
      e.v.rim = e.w.rim = true;
      boundary++;
    } else if (e.opposite.length !== 2) return null;
  }
  // 每只手只允许腕部的一圈开边，不切开与前臂相邻的边。
  if (faces.size !== 1962 || boundary !== 30) return null;
  // MMDLoader 给每个表情存完整的绝对坐标。若外部模型给手部另做了变形则原样保留。
  for (const morph of geometry.morphAttributes.position || []) {
    for (const i of vertices.keys()) {
      const j = i * 3;
      if (morph.array[j] !== position.array[j] || morph.array[j + 1] !== position.array[j + 1] ||
          morph.array[j + 2] !== position.array[j + 2]) return null;
    }
  }
  return { vertices, points, edges, faces, group };
}

// 局部 Loop 细分。把原点位移的一部分回补给它及相邻的边点，减小圆指尖的体积损失。
function smooth({ points, edges }) {
  const restore = 0.25;
  for (const v of points) {
    const n = v.ring.size;
    const beta = v.rim ? 0 : n === 3 ? 3 / 16 : 3 / (8 * n);
    v.shift = new Vector3();
    for (const u of v.ring) v.shift.add(u.p);
    v.shift.addScaledVector(v.p, -n).multiplyScalar(beta);
    v.next = v.p.clone().addScaledVector(v.shift, 1 - restore);
    v.mix = [[v, 1 - n * beta]];
    for (const u of v.ring) v.mix.push([u, beta]);
  }
  for (const e of edges.values()) {
    if (e.opposite.length !== 2) continue;
    const { v, w, opposite: [s, t] } = e;
    const next = v.p.clone().add(w.p).multiplyScalar(3 / 8)
      .addScaledVector(s.p, 1 / 8).addScaledVector(t.p, 1 / 8)
      .addScaledVector(v.shift, -restore / 2).addScaledVector(w.shift, -restore / 2);
    e.point = {
      next, normal: new Vector3(),
      mix: [[v, 3 / 8], [w, 3 / 8], [s, 1 / 8], [t, 1 / 8]],
    };
    points.push(e.point);
  }
}

function subdivide(geometry, { vertices, points, faces, group }) {
  const count = geometry.attributes.position.count;
  const index = geometry.index.array;
  const midpoints = new Map(), uvEdges = [];
  const midpoint = (i, j, edge) => {
    if (!edge.point) return null;
    const key = edgeKey(i, j, count);
    if (!midpoints.has(key)) {
      const id = count + uvEdges.length;
      vertices.set(id, edge.point);
      midpoints.set(key, id);
      uvEdges.push([i, j]);
    }
    return midpoints.get(key);
  };
  const out = [], a = new Vector3(), b = new Vector3(), n = new Vector3();
  const triangle = (i, j, k) => {
    out.push(i, j, k);
    const v = vertices.get(i), w = vertices.get(j), u = vertices.get(k);
    a.subVectors(w.next, v.next);
    b.subVectors(u.next, v.next);
    n.crossVectors(a, b).normalize();
    // 按角度累加法线，减少长窄三角形和 UV 缝造成的硬边。
    const alpha = a.angleTo(b);
    const beta = a.negate().angleTo(b.subVectors(u.next, w.next));
    v.normal.addScaledVector(n, alpha);
    w.normal.addScaledVector(n, beta);
    u.normal.addScaledVector(n, Math.PI - alpha - beta);
  };
  for (let k = group.start; k < group.start + group.count; k += 3) {
    const i = index[k], j = index[k + 1], l = index[k + 2];
    const face = faces.get(k);
    if (!face) { out.push(i, j, l); continue; }
    const x = midpoint(i, j, face[0]), y = midpoint(j, l, face[1]), z = midpoint(l, i, face[2]);
    if (x && y && z) {
      triangle(i, x, z); triangle(j, y, x); triangle(l, z, y); triangle(x, y, z);
    } else {
      // 腕圈有一条边与未细分的前臂相接，完整保留，只把该三角形分为三块。
      const [v, w, u, r, s] = !x ? [i, j, l, y, z] : !y ? [j, l, i, z, x] : [l, i, j, x, y];
      if (!r || !s) return null;
      triangle(v, w, r); triangle(v, r, s); triangle(u, s, r);
    }
  }
  for (const p of points) p.normal.normalize();
  return { out, uvEdges };
}

function blendSkin(point, skinIndex, skinWeight, rollBones) {
  if (point.skin) return point.skin;
  const weights = new Map();
  function add(i, factor) {
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const bone = skinIndex.array[k], amount = factor * skinWeight.array[k];
      if (amount > 0) weights.set(bone, (weights.get(bone) || 0) + amount);
    }
  }
  // 只沿网格相邻边展宽关节过渡带，防止从近在咫尺的另一根手指取到错误权重。
  for (const [v, factor] of point.mix) {
    const spread = v.rim ? 0 : 0.55;
    add(v.i, factor * (1 - spread));
    for (const u of v.ring) add(u.i, factor * spread / v.ring.size);
  }
  const top = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, pair) => s + pair[1], 0);
  point.skin = top.map(([bone, weight]) => [bone, weight / sum]);
  // 大幅翻掌时掌根内侧会挤进前臂。仅在原本混合了前臂捩骨的区域，
  // 用连续的二次曲线加宽过渡带，腕圈不动，纯手掌和指节也不受影响。
  const roll = point.skin.find(([bone]) => rollBones.has(bone));
  if (roll && roll[1] < 0.5) {
    const w = roll[1];
    roll[1] = 2 * w * (1 - w);
    for (const item of point.skin) if (item !== roll) item[1] *= (1 - roll[1]) / (1 - w);
  }
  return point.skin;
}

function expand(attr, count) {
  const data = new attr.array.constructor(count * attr.itemSize);
  data.set(attr.array);
  const result = new BufferAttribute(data, attr.itemSize, attr.normalized);
  result.name = attr.name;
  return result;
}

// 仅在首次上传 GPU 前调用。返回可用于手部着色的顶点编号，骨架不匹配时不改动模型。
export function refineHandSurface(mesh) {
  const geometry = mesh?.geometry;
  if (!geometry?.index || !mesh.skeleton?.bones || geometry.userData?.MMD?.format !== "pmx") return null;
  if (refined.has(geometry)) return refined.get(geometry);
  const attrs = geometry.attributes;
  if (geometry.morphTargetsRelative || Object.keys(geometry.morphAttributes).some(k => k !== "position") ||
      Object.keys(attrs).length !== 5 || !["position", "normal", "uv", "skinIndex", "skinWeight"].every(k => attrs[k])) return null;
  const patch = handPatch(mesh, geometry);
  if (!patch) return null;
  smooth(patch);
  const result = subdivide(geometry, patch);
  if (!result) return null;
  const { out, uvEdges } = result;
  const { vertices, group } = patch;
  const count = attrs.position.count;
  const next = Object.fromEntries(Object.entries(attrs).map(([k, attr]) => [k, expand(attr, count + uvEdges.length)]));
  const { position, normal, skinIndex, skinWeight, uv } = next;
  const rollBones = new Set(mesh.skeleton.bones.flatMap((b, i) => /^[左右]手捩3$/.test(b.name) ? [i] : []));
  for (const [i, v] of vertices) {
    if (v.rim) continue;
    position.setXYZ(i, v.next.x, v.next.y, v.next.z);
    normal.setXYZ(i, v.normal.x, v.normal.y, v.normal.z);
    const skin = blendSkin(v, attrs.skinIndex, attrs.skinWeight, rollBones);
    for (let j = 0; j < 4; j++) {
      skinIndex.array[4 * i + j] = skin[j]?.[0] ?? 0;
      skinWeight.array[4 * i + j] = skin[j]?.[1] ?? 0;
    }
  }
  uvEdges.forEach(([a, b], i) => uv.setXY(count + i,
    (uv.getX(a) + uv.getX(b)) / 2, (uv.getY(a) + uv.getY(b)) / 2));
  const ids = Uint32Array.from(vertices.keys());
  for (const [key, attr] of Object.entries(next)) geometry.setAttribute(key, attr);
  if (geometry.morphAttributes.position) {
    geometry.morphAttributes.position = geometry.morphAttributes.position.map(morph => {
      const updated = expand(morph, position.count);
      for (const i of ids) updated.setXYZ(i, position.getX(i), position.getY(i), position.getZ(i));
      return updated;
    });
  }
  const oldIndex = geometry.index.array;
  const delta = out.length - group.count;
  const updated = new (position.count > 65535 ? Uint32Array : Uint16Array)(oldIndex.length + delta);
  updated.set(oldIndex.subarray(0, group.start));
  updated.set(out, group.start);
  updated.set(oldIndex.subarray(group.start + group.count), group.start + out.length);
  geometry.setIndex(new BufferAttribute(updated, 1));
  group.count = out.length;
  for (const g of geometry.groups) if (g.start > group.start) g.start += delta;
  refined.set(geometry, ids);
  return ids;
}
