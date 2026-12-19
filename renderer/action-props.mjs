import * as THREE from "three";
import { phaseEnvelope } from "./motion.mjs";

// 道具跟随已经解算好的手指，不依赖窗口大小、转向或桌宠缩放。
const rigs = new WeakMap();
const right = new THREE.Vector3();

function shape(points, inner) {
  const outline = new THREE.Shape();
  for (let i = 0; i <= 2 * points; i++) {
    const angle = Math.PI * i / points;
    const radius = i % 2 ? inner : 1;
    outline[i ? "lineTo" : "moveTo"](radius * Math.sin(angle), radius * Math.cos(angle));
  }
  return outline;
}

// 圆角厚边和一小块高光，使指尖弹出的小心心在浅色衣服上也看得清。
function makeHeart() {
  const path = new THREE.Shape();
  path.moveTo(0, .46);
  path.bezierCurveTo(-.38, 1.15, -1.03, .79, -.97, .20);
  path.bezierCurveTo(-.93, -.23, -.41, -.55, 0, -.94);
  path.bezierCurveTo(.41, -.55, .93, -.23, .97, .20);
  path.bezierCurveTo(1.03, .79, .38, 1.15, 0, .46);
  const heart = new THREE.Mesh(new THREE.ExtrudeGeometry(path, {
    depth: .12, bevelThickness: .1, bevelSize: .09, bevelSegments: 3, curveSegments: 12,
  }), [new THREE.MeshBasicMaterial({color: 0xff759b}), new THREE.MeshBasicMaterial({color: 0xe63b69})]);
  const shine = new THREE.Mesh(new THREE.CircleGeometry(1, 16), new THREE.MeshBasicMaterial({color: 0xfff4ec}));
  shine.scale.set(.20, .095, 1);
  shine.position.set(-.60, .56, .23);
  shine.rotation.z = .62;
  heart.add(shine);
  heart.name = "heart";
  return heart;
}

function attach(mesh) {
  const group = new THREE.Group();
  group.name = "gestureProps";
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape(5, 0.51), {
    depth: 0.18, bevelThickness: 0.1, bevelSize: 0.09, bevelSegments: 3,
  }), [new THREE.MeshBasicMaterial({ color: 0xffe97f }), new THREE.MeshBasicMaterial({ color: 0xffa139 })]);
  group.add(star);
  const shard = new THREE.Mesh(new THREE.ShapeGeometry(shape(4, 0.33)),
    new THREE.MeshBasicMaterial({ color: 0xffd653, side: THREE.DoubleSide }));
  const sparks = [shard, shard.clone(), shard.clone()];
  group.add(...sparks);
  mesh.add(group);
  const bone = name => mesh.skeleton.getBoneByName(name);
  const rig = { group, star, sparks, left: bone("左中指１"), right: bone("右中指１"),
    tip: bone("右人指先") || bone("右人指３"),
    thumb: bone("右親指先") || bone("右親指２"),
    otherTip: bone("左人指先") || bone("左人指３") };
  rigs.set(mesh, rig);
  return rig;
}

const intervals = {
  highFive: [0.39, 0.64], eureka: [0.32, 0.72], offer: [0.19, 0.86],
  singleHeart: [.334, .795], doubleHeart: [.371, .80],
  blowKiss: [.523, .867],
  twinkle: [.211, .804],
};

// 星光与实际指尖绑定，先沿右手向外传，再到左手。只在第一次播放时创建几何体。
function fingertipLights(mesh, rig) {
  const group = new THREE.Group();
  group.name = "fingertipLights";
  const geo = new THREE.ShapeGeometry(shape(4, .32));
  const edge = new THREE.MeshBasicMaterial({ color: 0xffad2d, side: THREE.DoubleSide });
  const face = new THREE.MeshBasicMaterial({ color: 0xfff6ab, side: THREE.DoubleSide });
  const lights = [];
  for (const [side, prefix] of ["右", "左"].entries()) {
    for (const [i, finger] of ["人指", "中指", "小指"].entries()) {
      const name = prefix + finger;
      const tip = mesh.skeleton.getBoneByName(name + "先") || mesh.skeleton.getBoneByName(name + "３");
      if (!tip) continue;
      const spark = new THREE.Mesh(geo, edge);
      const fill = new THREE.Mesh(geo, face);
      fill.scale.setScalar(.68);
      fill.position.z = .025;
      spark.add(fill);
      group.add(spark);
      lights.push({ spark, tip, sign: side ? 1 : -1, i, delay: .08 * side + .039 * i });
    }
  }
  rig.group.add(group);
  return { group, lights };
}

function sparkle(mesh, rig, progress, weight) {
  const { group, lights } = rig.twinkle ??= fingertipLights(mesh, rig);
  rig.group.visible = group.visible = lights.length > 0;
  rig.group.position.set(0, 0, 0);
  rig.group.scale.setScalar(1);
  for (const { spark, tip, sign, i, delay } of lights) {
    const u = progress - delay;
    const t = (u - (u < .442 ? .242 : .446)) / .19;
    const glow = phaseEnvelope(t, .33, .41) * weight;
    spark.visible = glow > .001;
    if (!spark.visible) continue;
    mesh.worldToLocal(tip.getWorldPosition(spark.position));
    spark.position.x += sign * (.26 * t + (i - 1) * .13);
    spark.position.y += .21 + .62 * t;
    spark.position.z += .09;
    spark.rotation.z = sign * (.37 - .9 * t);
    const radius = glow * (i === 1 ? .34 : .235);
    spark.scale.set(.76 * radius, radius, 1);
  }
}

function showHeart(rig) {
  if (!rig.heart) {
    rig.heart = makeHeart();
    rig.group.add(rig.heart);
  }
  rig.heart.visible = true;
  return rig.heart;
}

export function updateActionProps(mesh, pose) {
  const old = rigs.get(mesh);
  if (old) old.group.visible = false;
  // 回抱时小心心随两掌一起向胸口靠拢，位于指腹后方。被打断时随手势一起淡出。
  const hug = pose.gesture?.hugHeart || 0;
  if (hug > .001 && !intervals[pose.gestureName] && mesh.skeleton?.getBoneByName) {
    const rig = old || attach(mesh);
    const { group, star, sparks, left, right: hand } = rig;
    if (!left || !hand) return;
    if (rig.twinkle) rig.twinkle.group.visible = false;
    star.visible = false;
    for (const spark of sparks) spark.visible = false;
    const heart = showHeart(rig);
    left.getWorldPosition(group.position);
    group.position.lerp(hand.getWorldPosition(right), .5);
    mesh.worldToLocal(group.position);
    group.position.y += .145;
    group.position.z -= .615;
    group.scale.setScalar(hug);
    heart.rotation.set(-.085, 0, .09 * (pose.gesture.headZ || 0));
    heart.scale.set(.91, .89, 1);
    group.visible = true;
    return;
  }
  let name = pose.gestureName, progress = pose.gestureProgress, weight = 1;
  if (!intervals[name]) {
    const fading = pose.fade?.get("gesture");
    if (!intervals[fading?.spec?.name]) return;
    name = fading.spec.name;
    progress = fading.spec.progress;
    weight = fading.weight;
  }
  const [start, end] = intervals[name];
  const t = (progress - start) / (end - start);
  const size = phaseEnvelope(t, 0.24, 0.68) * weight;
  if (!(size > 0.001) || !mesh.skeleton?.getBoneByName) return;

  const rig = old || attach(mesh);
  const { group, star, sparks, left, right: hand, tip } = rig;
  if (rig.twinkle) rig.twinkle.group.visible = false;
  if (rig.heart) rig.heart.visible = false;
  star.visible = false;
  for (const spark of sparks) spark.visible = name !== "twinkle";
  if (name === "twinkle") return sparkle(mesh, rig, progress, weight);
  const gift = name === "offer", idea = name === "eureka";
  const single = name === "singleHeart", double = name === "doubleHeart";
  const kiss = name === "blowKiss";
  const anchor = idea || single || double || kiss ? tip : left;
  const pair = single ? rig.thumb : double ? rig.otherTip : gift ? hand : null;
  if (!anchor || ((gift || single || double) && !pair)) return;
  anchor.getWorldPosition(group.position);
  if (pair) group.position.lerp(pair.getWorldPosition(right), 0.5);
  mesh.worldToLocal(group.position);
  group.visible = true;
  group.position.z += 0.15;
  star.visible = gift;
  group.scale.setScalar(size);
  if (single || double || kiss) {
    const heart = showHeart(rig);
    const pulse = 1 + .12 * Math.sin(4 * Math.PI * (t - .17));
    heart.scale.setScalar((kiss ? .29 + .25 * t : single ? .39 : .36) * pulse);
    heart.rotation.set(.03, .19 * Math.sin(8 * t), single ? .16 : .07 * Math.sin(7 * t));
    if (kiss) {
      // 起点贴在食指上。手收回时爱心沿弧线继续前飞，按进度采样使拖动预览也能复现。
      const free = Math.min(1, t / .51);
      group.position.lerp(right.set(-1.68, 11.42, 4.11), free * free * (3 - 2 * free));
      group.position.x -= .19 + 2.36 * t + .31 * Math.sin(2 * Math.PI * t);
      group.position.y += .17 + 2.42 * t + .63 * Math.sin(Math.PI * t);
      group.position.z += 1.45 * t;
      heart.rotation.z = -.16 * Math.cos(t * Math.PI * 2);
    } else {
      group.position.x -= single ? .11 + .31 * t : 0;
      group.position.y += (single ? .48 : .57) + .58 * t;
    }
    for (const [i, spark] of sparks.entries()) {
      const s = (.08 + .038 * Math.sin(14 * t + i * 2)) * (i === 2 ? .67 : 1);
      spark.scale.set(s * .72, s, s);
      spark.rotation.z = .24 * Math.sin(t * 6 + i);
      spark.position.set((i === 1 ? 1 : -1) * (.51 + .19 * t), i === 2 ? .31 : -.22 + .18 * i, .12);
    }
    return;
  }

  if (gift) {
    group.position.y += 0.84 + 0.07 * Math.sin(t * 11);
    star.scale.setScalar(0.63);
    star.rotation.set(0.08, Math.sin(t * 9) * 0.31, 0.13 * Math.cos(t * 8));
  }
  sparks.forEach((spark, i) => {
    const angle = (gift ? 0.2 : 0.03) + i * (gift ? 1.37 : 0.83);
    const radius = gift ? 0.82 : idea ? 0.54 + t * 0.28 : 0.96 + t * 0.44;
    spark.position.set((idea ? -1 : 1) * Math.cos(angle) * radius, Math.sin(angle) * radius, 0.17);
    const r = (gift ? 0.14 : i === 1 ? 0.31 : 0.21) * (1 + 0.2 * Math.sin(13 * t + i * 2));
    spark.scale.set(r * 0.71, r, r);
    spark.rotation.z = 0.15 * Math.cos(t * 8 + i);
  });
}
