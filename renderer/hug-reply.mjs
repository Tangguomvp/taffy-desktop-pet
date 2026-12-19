import askHug from "./ask-hug.mjs";
import { beat } from "./gesture-pack.mjs";

// 主动邀请时一直等到心愿结束。张开双臂后缓缓来回勾手，回应从屏幕上这一帧接起。
export function hugInviteTime(elapsedMs) {
  const open = .49 * askHug.duration;
  if (elapsedMs <= open) return Math.max(elapsedMs, 0);
  const sway = (1 - Math.cos((elapsedMs - open) * Math.PI / 3100)) / 2;
  return open + .20 * askHug.duration * sway;
}

// 回应发生在桌宠上。预览中的邀请始终按原时间播放，不会等待点击。
const holdMs = 2390;
export function hugReply(elapsedMs) {
  const phase = elapsedMs / askHug.duration;
  if (!(phase >= 0 && phase <= .86)) return null;
  // 提前点到时也先让她张开双手。用同一条时间线，切换动作就可以立即中止。
  const start = Math.max(.415 * askHug.duration, elapsedMs);
  const at = start / askHug.duration;
  const open = askHug.sampler(at);
  const tucked = askHug.sampler(.20);
  return {
    duration: start + holdMs,
    sample(elapsed) {
      if (elapsed <= start) return askHug.sampler(elapsed / askHug.duration);
      const t = (elapsed - start) / holdMs;
      if (t >= 1) return askHug.sampler(1);
      const gather = beat(t, 0, .294, 1, 2);
      const squeeze = beat(t, .117, .328, .535, .858);
      const nuzzle = Math.sin((t - .12) * Math.PI * 2.65) * squeeze;
      const release = beat(t, .66, 1, 1, 2);
      const m = {};
      for (const key of Object.keys(open)) {
        m[key] = open[key] + (tucked[key] - open[key]) * gather;
      }
      // 肩头稍稍前送，先收掌，再用指尖轻轻回勾。
      m.targetXOffset += .265 * squeeze;
      m.targetXOffsetL -= .265 * squeeze;
      m.targetYOffset += .123 * squeeze + .063 * nuzzle;
      m.targetYOffsetL += .123 * squeeze - .063 * nuzzle;
      m.targetZOffset += .142 * squeeze;
      m.targetZOffsetL += .142 * squeeze;
      m.shoulderR += .033 * squeeze + .012 * nuzzle;
      m.shoulderL += .033 * squeeze - .012 * nuzzle;
      m.headZ += .174 * nuzzle;
      m.headX += .039 * squeeze;
      m.bodyX += .061 * squeeze;
      m.bodyZ -= .043 * nuzzle;
      m.smileEyes = .94 * beat(t, .147, .267, .562, .768);
      m.hugHeart = beat(t, .02, .236, .646, .827);
      for (const [i, digit] of ["pinky", "ring", "middle", "index", "thumb"].entries()) {
        const grip = (.411 - .069 * i) * beat(t - i * .011, .12, .317, .531, .766);
        m[digit + "R"] += grip;
        m[digit + "L"] += grip;
      }
      // 收手时先向裙侧让出空间，再把手臂控制权交回待机。
      const arc = 4 * release * (1 - release);
      m.targetXOffset -= 1.05 * arc;
      m.targetXOffsetL += 1.05 * arc;
      m.targetYOffset -= .29 * arc;
      m.targetYOffsetL -= .29 * arc;
      for (const key of ["weight", "headX", "headY", "headZ", "upperY", "bodyX", "bodyZ", "shoulderR", "shoulderL"]) {
        m[key] *= 1 - release;
      }
      return m;
    },
  };
}
