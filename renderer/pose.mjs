// 桌宠、预览和截图共用同一套姿态与骨骼驱动。桌宠可以额外传入视线、表情和中断残影。
import {
  ACTIONS,
  BODY_REST,
  GESTURE_REST,
  bodyDuration,
  bodyHands,
  bodyMotion,
  gestureDuration,
  gestureControlsArms,
  gestureMotion,
} from "./actions.mjs";
import {
  applyFingers,
  applyMeetStages,
  applyPinchStages,
  applyWrist,
  blendArmStages,
  gestureMeet,
  gesturePalm,
  gesturePinch,
  gestureShape,
  measureHandFrames,
  meetOf,
  palmOf,
  pinchOf,
  resolveGesture,
  resolveHands,
  shapeOf,
} from "./arm-ik.mjs";
import {
  WALK_STEP_RATE,
  facingYawForDirection,
  phaseEnvelope,
  pickByAliasPriority,
  sampleIdleMotion,
  sampleSpinMotion,
  spinDuration,
  sampleStompMotion,
  sampleWalkMotion,
} from "./motion.mjs";
import { updateActionProps } from "./action-props.mjs";

// 某个动作在 elapsed 秒时的所有通道
export function sampleStompPose(p) {
  const fist = phaseEnvelope(p, .23, .64);
  if (fist === 0) return { ...sampleStompMotion(p), fist };
  // 先屈小指再包住拇指，落脚后松开，不把拳头一直攥到收势。
  const loose = 1 - phaseEnvelope(p, .32, .48);
  return {
    ...sampleStompMotion(p), fist,
    indexR: -.53 * loose, middleR: -.32 * loose, ringR: -.2 * loose,
    indexL: -.62 * loose, middleL: -.4 * loose, ringL: -.24 * loose,
    thumbR: -.47 * loose, thumbL: -.54 * loose,
    shoulderR: .056 * phaseEnvelope(p, .28, .32) - .037 * phaseEnvelope(p, .46, .51),
    shoulderL: .025 * phaseEnvelope(p, .32, .56),
  };
}

export function sampleActionPose(spec, elapsedSeconds, idleTime) {
  const idle = sampleIdleMotion(idleTime);
  const seconds = Math.max(0, Number(elapsedSeconds) || 0);
  let spin = sampleSpinMotion(0);
  let stomp = sampleStompMotion(1);
  let gesture = GESTURE_REST;
  let gestureName = "";
  let gestureProgress = 0;
  let body = BODY_REST;
  let walk = sampleWalkMotion(0, 0);
  let facing = 0;
  let finished = false;

  if (spec && spec.kind === "spin") {
    const p = Math.min(1, seconds / spinDuration());
    spin = sampleSpinMotion(p);
    facing = spin.turns * Math.PI * 2;
    finished = p >= 1;
  } else if (spec && spec.kind === "gesture") {
    const duration = gestureDuration(spec.gesture) / 1000;
    const p = duration > 0 ? Math.min(1, seconds / duration) : 1;
    gesture = gestureMotion(spec.gesture, p) || GESTURE_REST;
    gestureProgress = p;
    gestureName = gesture.weight > 0.001 ? spec.gesture : "";
    finished = p >= 1;
  } else if (spec && spec.kind === "stomp") {
    const p = Math.min(1, seconds);
    stomp = sampleStompPose(p);
    finished = p >= 1;
  } else if (spec && spec.kind === "body") {
    const duration = bodyDuration(spec.action) / 1000;
    const p = duration > 0 ? Math.min(1, seconds / duration) : 1;
    body = bodyMotion(spec.action, p) || BODY_REST;
    finished = p >= 1;
  } else if (spec && spec.kind === "walk") {
    walk = sampleWalkMotion(seconds, 1);
    facing = facingYawForDirection(-1, 1);
  }

  return { spec, idle, spin, stomp, gesture, gestureName, gestureProgress, body, walk, facing, finished };
}

// 1883 的普通「センター」是空辅助骨，真正带动全身的是「センター++」。
const rigCache = new WeakMap();
export function rigOf(mesh) {
  if (rigCache.has(mesh)) return rigCache.get(mesh);
  const get = (...names) => pickByAliasPriority(mesh.skeleton.bones, names);
  const side = (prefix, en) => ({
    arm: get(prefix + "腕D"),
    elbow: get(prefix + "ひじD"),
    shoulder: get(prefix + "肩D"),
    leg: get(prefix + "足D", prefix + "足", prefix + "腿", en + "Leg"),
    knee: get(prefix + "ひざD", prefix + "ひざ", prefix + "膝", en + "Knee"),
    ankle: get(prefix + "足首D", prefix + "足首", prefix + "脚踝", en + "Ankle"),
  });
  const rig = {
    head: get("頭", "头", "Head"), neck: get("首"),
    upper: get("上半身"), lower: get("下半身"),
    center: get("センター++", "センター+", "センター", "センター2", "Center"),
    R: side("右", "Right"), L: side("左", "Left"),
    frames: measureHandFrames(mesh),
  };
  rigCache.set(mesh, rig);
  return rig;
}

// 腿骨位移必须基于静息位置，否则每帧累加会让腿越走越远
const restPositions = new WeakMap();
function setOffset(bone, x, y) {
  if (!restPositions.has(bone)) restPositions.set(bone, bone.position.clone());
  const rest = restPositions.get(bone);
  bone.position.set(rest.x + (x || 0), rest.y + (y || 0), rest.z);
}

// 手指的附加角度与手势一起保存、淡出，不用另起一个计时器。
function fingerMotion(motion) {
  let offset;
  for (const side of ["R", "L"]) {
    for (const finger of ["thumb", "index", "middle", "ring", "pinky"]) {
      const value = motion[finger + side];
      if (!value) continue;
      offset ??= {};
      offset[side] ??= {};
      offset[side][finger] = value;
    }
  }
  return offset;
}

// 动作可以动态指定指尖朝向。打断后使用当时的采样值，避免手腕突然回正。
function samplePalm(palm, motion) {
  for (const key of ["R", "L", "fingerR", "fingerL"]) {
    if (typeof palm?.[key] === "function") palm[key] = palm[key](motion);
  }
  return palm;
}

// 淡出时还要保留打断那一刻的抬手幅度。否则手刚抬一半就会先跳到最高处。
function addGesture(stages, name, motion, fade = 1) {
  const weight = fade * motion.weight;
  if (!name || !(weight > 0.001)) return;
  stages.push({
    solved: resolveGesture(name, motion), weight,
    palm: samplePalm(gesturePalm(name), motion), shape: gestureShape(name),
    fingerMotion: fingerMotion(motion),
    pinch: gesturePinch(name), meet: gestureMeet(name),
  });
}

function addBodyHands(stages, spec, motion, fade = 1) {
  const weight = fade * Math.min(1, motion.handW || 0);
  if (!(weight > 0.001)) return;
  const offsets = fingerMotion(motion);
  // 上臂由舞步或躯干带动时，仍可逐指收放，不把手锁定到固定位置。
  if (!spec) {
    if (offsets) stages.push({ weight, fingerMotion: offsets });
    return;
  }
  const dx = motion.handDX || 0;
  const solved = resolveHands(spec, {
    targetXOffset: dx, targetXOffsetL: motion.handDXL ?? -dx,
    targetYOffset: motion.handDY || 0, targetYOffsetL: motion.handDYL ?? motion.handDY ?? 0,
    targetZOffset: motion.handDZ || 0, targetZOffsetL: motion.handDZL ?? motion.handDZ ?? 0,
  });
  const palm = samplePalm(palmOf(spec), motion);
  stages.push({
    solved, weight, palm, shape: shapeOf(spec), fingerMotion: offsets,
    pinch: pinchOf(spec), meet: meetOf(spec),
  });
}

export function armStagesForPose(pose) {
  const stages = [];
  const walkWeight = pose.walkWeight ?? (pose.spec?.kind === "walk" ? 1 : 0);
  if (walkWeight > 0.001) stages.push({
    weight: walkWeight, shape: { R: "relaxed", L: "relaxed" }, fingerMotion: fingerMotion(pose.walk),
  });
  if (pose.stomp.fist > 0.001) stages.push({
    weight: pose.stomp.fist, shape: shapeOf(bodyHands("stomp")), fingerMotion: fingerMotion(pose.stomp),
  });
  if (pose.spin?.unfold > .001) stages.push({ weight: pose.spin.unfold, shape: { R: "open", L: "open" } });
  const hands = pose.spec?.hands || bodyHands(pose.bodyName ?? pose.spec?.action);
  addBodyHands(stages, hands, pose.activeBody || pose.body);
  addGesture(stages, pose.gestureName, pose.activeGesture || pose.gesture);
  if (pose.fade) {
    const b = pose.fade.get("body");
    const g = pose.fade.get("gesture");
    if (b?.spec) addBodyHands(stages, bodyHands(b.spec.name), b.motion, b.weight);
    if (g?.spec) addGesture(stages, g.spec.name, g.motion, g.weight);
  }
  return stages;
}

export function applyMotionPose(mesh, pose) {
  const { idle, spin, stomp, gesture, body, walk, expression = {}, look = {} } = pose;
  // 先测静息手型，再动任何一根骨头。缓存的衣服再次穿上时沿用第一次的基准。
  const rig = rigOf(mesh);
  const { head, neck, upper, lower, center, frames } = rig;
  mesh.rotation.y = pose.facing;

  if (upper) {
    upper.rotation.z = idle.bodyZ + spin.bodyX + gesture.bodyZ + walk.bodyZ + stomp.bodyZ + (body.bodyZ || 0);
    upper.rotation.x = idle.breath + idle.bodyX + (expression.upperX || 0) + spin.bodyZ + walk.bodyX + stomp.bodyX
      + (gesture.bodyX || 0) + (body.bodyX || 0) + (stomp.impact + (body.impact || 0)) * 0.025;
    upper.rotation.y = walk.upperY + stomp.upperY + (spin.upperY || 0) + (gesture.upperY || 0) + (body.upperY || 0);
  }
  if (lower) lower.rotation.y = walk.lowerY + stomp.lowerY + (body.lowerY || 0);
  if (head) {
    head.rotation.x = idle.headX + (look.x || 0) + (expression.headX || 0) + gesture.headX + stomp.headX + walk.headX + (body.headX || 0) + (spin.headX || 0);
    head.rotation.y = idle.headY + (look.y || 0) + (expression.headY || 0) + (spin.headY || 0) + (gesture.headY || 0) + walk.headY + (body.headY || 0);
    head.rotation.z = idle.headZ + (expression.headZ || 0) + spin.bodyX * 0.45 + gesture.headZ + stomp.headZ + (body.headZ || 0);
  }
  if (neck) neck.rotation.x = idle.breath * 0.6 + (look.x || 0) * 0.35 + gesture.headX * 0.3;
  if (center) {
    const bounce = (expression.bounce || 0) * Math.max(0, Math.sin((pose.time || 0) * 5.6)) ** 2 * 0.1;
    const grounded = Math.min(1, Math.max(spin.ground || 0, body.ground || 0));
    setOffset(center, walk.centerX + stomp.centerX + (body.centerX || 0),
      (idle.centerY + bounce) * (1 - grounded) + spin.centerY + walk.centerY +
      stomp.centerY + (body.centerY || 0) + (body.floorAdjust || 0));
  }

  const stages = armStagesForPose(pose);
  const open = Math.max(spin.armOpen || 0, body.armOpen || 0);
  // 预览直接采样表情。桌宠已在平滑前排除手势的表情抬臂，不能再硬切上一帧的余量。
  const ownArms = gestureControlsArms(pose.spec?.gesture);
  // 留足蓬裙和袖口的间隙，手指自然落在裙侧。
  const locomotion = pose.walkWeight ?? (pose.spec?.kind === "walk" ? 1 : 0);
  const relaxed = (1 - open) * (1 - .56 * locomotion);
  const drop = (0.405 + .112 * relaxed) * (1 - open);
  const applySide = (s, sign) => {
    const { arm, elbow, shoulder, leg, knee, ankle } = rig[s];
    const lift = ownArms ? 0 : expression["arm" + s] || 0;
    const raise = Math.max(lift * (.24 + .29 * lift), open * 0.65);
    const swing = (pose.talking ? 0.2 : 1) * (1 - Math.min(1, raise * 1.5));
    const baseArm = {
      x: idle["arm" + s] * swing + idle.breath * 0.6 - walk["arm" + s] + stomp["arm" + s] + (body["arm" + s] || 0),
      y: (body["armY" + s] || 0) - (spin.armLag || 0) + sign * .14 * (spin.armOpen || 0),
      z: sign * (drop - raise * 1.15) + (body["armZ" + s] || 0) - (spin.armLead || 0),
    };
    const baseElbow = {
      x: -(.30 + .23 * lift) * relaxed - (ownArms ? 0 : expression.elbow || 0) - open * 0.25 - walk["elbow" + s] - (body["elbow" + s] || 0),
      y: 0, z: -sign * (.204 * relaxed + (spin.gather || 0)),
    };
    if (arm) {
      const a = blendArmStages(baseArm, stages, s, "upper");
      arm.rotation.set(a.x, a.y, a.z);
    }
    if (elbow) {
      const e = blendArmStages(baseElbow, stages, s, "elbow");
      elbow.rotation.set(e.x, e.y, e.z);
    }
    if (shoulder) {
      const key = "shoulder" + s;
      const sway = (idle[key] || 0) * (1 - locomotion) + (walk[key] || 0);
      shoulder.rotation.z = -sign * (open * .1 + (gesture[key] || 0) + (body[key] || 0) +
        (stomp[key] || 0) + sway * (1 - gesture.weight) * (1 - (body.handW || 0)) * (1 - open));
    }

    // PMX 转成 Three 后面向 +Z，大腿向 -Y。向前屈髋是绕 X 负转，屈膝相反。
    const sum = key => (walk[key] || 0) + (stomp[key] || 0) + (spin[key] || 0) + (body[key] || 0);
    if (leg) {
      leg.rotation.x = -sum("leg" + s);
      leg.rotation.z = sum("leg" + s + "Z");
      setOffset(leg, sum("leg" + s + "X"), sum("leg" + s + "Y"));
    }
    if (knee) knee.rotation.x = -sum("knee" + s);
    // 步态里已抵消髋与膝的转角，其他动作给的是局部脚踝屈伸。
    const foot = "foot" + s;
    if (ankle) {
      ankle.rotation.x = walk["ankle" + s] - stomp[foot] - (spin[foot] || 0) - (body[foot] || 0);
      ankle.rotation.z = sum(foot + "Z");
    }
  };
  applySide("R", 1);
  applySide("L", -1);
  mesh.updateMatrixWorld(true);
  if (frames) {
    applyWrist(mesh, frames, stages, { matricesReady: true });
    applyFingers(mesh, frames, stages, { resting: true, idle });
    applyPinchStages(mesh, frames, stages);
    applyMeetStages(mesh, frames, stages);
  }
  mesh.skeleton.update();
  updateActionProps(mesh, pose);
}

// 静帧预览用的采样相位：选每个动作最有辨识度的一瞬间
export const PREVIEW_PHASES = {
  idle: 0,
  wave: 0.5,
  peace: 0.5,
  cheer: 0.40,
  lookAround: 0.28,
  heart: 0.52,
  dance: 0.42,
  bow: 0.45,
  nod: 0.32,
  shake: 0.31,
  tilt: 0.5,
  spin: 0.55,
  touch: 0.5,
  stomp: 0.3,
  walk: 0.25,
  ...Object.fromEntries(ACTIONS.filter(a => a.phase != null).map(a => [a.id, a.phase])),
};

// 把预览相位换算成 sampleActionPose 需要的秒数
export function previewElapsed(spec, phase) {
  const p = Math.max(0, Math.min(1, Number(phase) || 0));
  if (!spec) return 0;
  if (spec.kind === "spin") return p * spinDuration();
  if (spec.kind === "stomp") return p;
  if (spec.kind === "gesture") return (p * gestureDuration(spec.gesture)) / 1000;
  if (spec.kind === "body") return (p * bodyDuration(spec.action)) / 1000;
  if (spec.kind === "walk") return p * 2 / WALK_STEP_RATE;
  return 0;
}
