import { MathUtils, Quaternion, Vector3 } from "three";
import { ARM_IK, applyFingers, applyWrist, resolveHands } from "./arm-ik.mjs";
import { rigOf } from "./pose.mjs";

const unit = v => MathUtils.clamp(Number(v) || 0, 0, 1);

// 牵手只占用一边的手臂，另一边保留走路摆臂、呼吸或被打断的动作。
// 每帧在 applyMotionPose 后调用。dx/dy 为鼠标相对手腕的偏移，单位为窗口高度。
export function applyHandHold(mesh, { side, weight, time = 0, dx = 0, dy = 0, grip = 0 } = {}) {
  const w = unit(weight);
  if (!mesh?.skeleton || !w || (side !== "R" && side !== "L")) return false;
  const rig = rigOf(mesh);
  const { arm, elbow, shoulder } = rig[side];
  const frame = rig.frames?.[side];
  const prefix = side === "R" ? "右" : "左";
  const wrist = mesh.skeleton.getBoneByName(prefix + "手首D") || mesh.skeleton.getBoneByName(prefix + "手首");
  if (!arm || !elbow || !wrist || !frame) return false;

  const sign = side === "R" ? -1 : 1;
  const hold = unit(grip);
  const reach = Math.tanh(15 * sign * dx);
  const lift = Math.tanh(-15 * dy);
  const sway = Math.sin(time * 3.7);
  const bob = sway * (.085 - .055 * hold);
  const target = new Vector3(
    sign * (3.82 + .84 * reach - .12 * hold),
    8.36 + 1.39 * lift + bob + .12 * hold,
    1.93 - .42 * reach + .16 * hold,
  );
  // 即使鼠标被拖到屏幕另一端也留一点屈肘，不在极限距离附近突然锁死。
  const base = ARM_IK[side];
  target.sub(base.shoulder).clampLength(0, base.upperLen + base.foreLen - .17).add(base.shoulder);
  const solved = resolveHands({
    [side]: target, ["elbowDir" + side]: { x: sign * .51, y: -1, z: -.15 },
  });
  if (shoulder) shoulder.rotation.z += sign * w * (.035 + .023 * lift);
  const q = new Quaternion();
  arm.quaternion.slerp(q.setFromEuler(solved[side].upper), w);
  elbow.quaternion.slerp(q.setFromEuler(solved[side].elbow), w);

  // 从本帧原有手势接过去，松手仍能退回走路或其他手势的腕部与指节角度。
  const frames = { [side]: frame };
  const bones = [wrist, ...(frame.roll?.bones || [])];
  for (const chain of Object.values(frame.fingers)) for (const joint of chain) bones.push(joint.bone);
  const before = w < 1 && bones.map(b => b.quaternion.clone());
  const twist = frame.roll?.angle;
  // 手臂向外抬高时适当收掌，不让掌心为了朝上而过度拧转前臂。
  const palmY = .39 - .26 * hold - .18 * Math.max(0, reach + lift);
  applyWrist(mesh, frames, [{
    weight: 1, solved,
    palm: {
      [side]: { x: -sign * .93, y: palmY, z: .62 },
      finger: { x: sign * (.81 + .22 * reach), y: .22 + .34 * lift, z: 1 },
    },
  }], { matricesReady: true });

  // 先小指、无名指，再食指和拇指；保留掌心空隙，不攥成实拳。
  const curl = (start, end, amount) => amount * MathUtils.smoothstep(hold, start, end);
  const invite = (1 - hold) * (.5 + .5 * sway);
  const fingerMotion = {
    pinky: .14 + curl(0, .68, 1.46) + .09 * invite,
    ring: .14 + curl(.04, .75, 1.47) + .14 * invite,
    middle: .09 + curl(.10, .82, 1.44) + .18 * invite,
    index: .08 + curl(.17, .92, 1.32) + .19 * invite,
    thumb: .055 + curl(.22, 1, .89),
  };
  applyFingers(mesh, frames, [{
    weight: 1, shape: { [side]: "fan" }, fingerMotion: { [side]: fingerMotion },
  }]);
  if (before) {
    bones.forEach((b, i) => b.quaternion.slerp(before[i], 1 - w));
    if (frame.roll) frame.roll.angle = MathUtils.lerp(twist, frame.roll.angle, w);
  }
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
  return true;
}
