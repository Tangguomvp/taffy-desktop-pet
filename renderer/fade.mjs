// 动作被打断时的淡出（residual fade）
//
// 为什么需要这一层：
//   所有离散动作的曲线在 p=0 / p=1 都精确归零（见 motion.mjs 顶部约定），所以
//   "自然播完"本来就不会跳变。但**中途被打断**时（点新动作、拖她、连点、去走路），
//   旧动作会从当前值直接归零，那一帧就是硬切——动作越夸张（转圈张臂、双手叉腰），
//   硬切越明显。这里补一层 0.18s 的淡出。
//
// 关键设计：冻结的是**已经算好的曲线输出**，不是动作进度。
//   所以淡出期间手是从"当时那个位置"平滑收回 base 姿态，而不是把没做完的动作
//   倒着播一遍（倒播会出现"手先往回缩再放下"这种鬼畜画面）。
//
// 用法：
//   const fade = createActionFade();
//   // 打断那一刻（事件处理里）：
//   fade.capture("gesture", sampleGestureMotion(name, u), { kind: "gesture", name });
//   // 每帧（tick 里）：
//   fade.tick(dt);
//   const r = fade.get("gesture");           // { motion, weight, spec } | null
//   if (r) merged = addMotion(merged, scaleMotion(r.motion, r.weight));   // 加性通道
//   // IK 类通道不要 scale 再 lerp（会变成 w²），直接拿 r.weight 当混合级权重。

export const FADE_SECONDS = 0.18;

// 两端导数都为 0：接上和脱开都不会有速度突变
export function smoothstep(x) {
  const v = Math.max(0, Math.min(1, Number(x) || 0));
  return v * v * (3 - 2 * v);
}

// 只保留有限的数值通道；字符串/对象（比如 spec）不参与缩放
export function numericChannels(motion) {
  const out = {};
  if (!motion || typeof motion !== "object") return out;
  for (const key of Object.keys(motion)) {
    const v = motion[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
  }
  return out;
}

// 加性通道用：按权重缩放一份副本（不修改入参）
export function scaleMotion(motion, weight) {
  const w = Number.isFinite(weight) ? weight : 0;
  const out = numericChannels(motion);
  if (w !== 1) {
    for (const key of Object.keys(out)) out[key] *= w;
  }
  return out;
}

// 两帧动作输出相加（通道并集，缺的当 0）。返回新对象，不修改入参。
export function addMotion(a, b) {
  const out = numericChannels(a);
  const other = numericChannels(b);
  const keys = Object.keys(other);
  if (keys.length === 0) return out;
  for (const key of keys) {
    out[key] = (out[key] || 0) + other[key];
  }
  return out;
}

export function createActionFade({ fadeSeconds = FADE_SECONDS } = {}) {
  const seconds = Number(fadeSeconds) > 0 ? Number(fadeSeconds) : FADE_SECONDS;
  const slots = new Map();

  return {
    get seconds() {
      return seconds;
    },

    get active() {
      return slots.size > 0;
    },

    // 把打断瞬间的输出冻结下来。spec 是可选元数据（IK 要靠它才知道解哪个手势）
    capture(slot, motion, spec = null) {
      const channels = numericChannels(motion);
      if (Object.keys(channels).length === 0) {
        slots.delete(slot);
        return false;
      }
      slots.set(slot, {
        motion: channels,
        spec: spec || null,
        elapsed: 0,
        weight: 1,
      });
      return true;
    },

    // { motion, weight, spec } —— motion 是**未缩放**的那一帧，缩放交给调用方
    get(slot) {
      const rec = slots.get(slot);
      if (!rec) return null;
      return { motion: rec.motion, weight: rec.weight, spec: rec.spec };
    },

    has(slot) {
      return slots.has(slot);
    },

    // 推进时间。dt 异常（0/负数/NaN）时不推进，避免时钟抖动把淡出瞬间跳完。
    // 返回是否还有残留。
    tick(dt) {
      const step = Number(dt);
      if (!Number.isFinite(step) || step <= 0) return slots.size > 0;
      for (const [slot, rec] of slots) {
        rec.elapsed += step;
        if (rec.elapsed >= seconds) {
          rec.weight = 0;
          slots.delete(slot);
          continue;
        }
        rec.weight = 1 - smoothstep(rec.elapsed / seconds);
      }
      return slots.size > 0;
    },

    clear() {
      slots.clear();
    },
  };
}
