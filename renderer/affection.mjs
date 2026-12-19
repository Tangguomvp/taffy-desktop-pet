import { levelOf } from "./play-state.mjs";

// 对应游乐屋五档亲密度。留出充足时间，让无人理会的小菲能按原节奏打瞌睡。
const gaps = [[95, 135], [80, 113], [65, 95], [54, 78], [42, 63]];
const pat = [
  ["可以摸摸头吗？", "耳朵想被揉揉～"],
  ["借我一只手喵～", "想要轻轻摸一下。"],
  ["头发吹乱啦，帮帮我？", "小猫来蹭蹭啦！"],
  ["来嘛来嘛，摸摸头～", "手心给我暖暖喵。"],
  ["今天也要贴贴！", "最喜欢你摸头啦～"],
];
const fish = [
  ["可以分我一条吗？", "有小鱼干的香味！"],
  ["肚子咕噜叫啦。", "来一条小鱼干嘛～"],
  ["小猫的点心时间到！", "想吃你手里那条～"],
  ["藏的小鱼干，分我嘛？", "想要你亲手喂喵～"],
  ["你喂的那条最香！", "最喜欢和你吃点心～"],
];
const hug = [
  ["可以抱一下吗？", "分我一个小小的抱抱？"],
  ["抱抱就暖和啦～", "张开手等你啦！"],
  ["跑来讨个抱抱～", "借我靠一会儿嘛。"],
  ["抱紧一点点嘛～", "想窝在你怀里喵。"],
  ["最喜欢你的抱抱啦！", "再抱一小会儿嘛～"],
];
const wishes = {
  head: { lines: pat, pose: "askPat" },
  feed: { lines: fish, pose: "askFish" },
  hug: { lines: hug, pose: "askHug" },
};

// 关闭联动只固定主动行为的频率，台词和等待时间仍然对应真实亲密度。
const clingTier = (state, options) => options?.bondCling === false ? 2 : levelOf(state);

export function kissChance(state, options) {
  if (options?.kissPace === "off") return 0;
  const base = [.10, .15, .20, .25, .30][clingTier(state, options)];
  return options?.kissPace === "often" ? base + .25 : base;
}

export function delayMs(state, random = Math.random, pace = "normal", options) {
  const [low, high] = gaps[clingTier(state, options)];
  const seconds = low + (high - low) * random();
  // 偶尔模式也要在进入打盹前给她一次机会，避免越过 155 秒的安静期。
  const delay = pace === "quiet" ? seconds + (150 - seconds) * .46 :
    pace === "often" ? seconds * .62 : seconds;
  return Math.round(delay * 1000);
}

function pickWish(state, previous, random, options) {
  const base = [.16, .21, .27, .33, .40][clingTier(state, options)];
  const hugChance = options?.hugPace === "off" ? 0 : options?.hugPace === "often" ? base + .20 : base;
  // 抱抱占用一部分邀请，剩下的按原有比例分配。缺货或刚喂过时用摸头补位。
  const fishChance = .45 * (1 - hugChance);
  const roll = random();
  if (roll < fishChance) return state.snacks > 0 && previous?.type !== "feed" ? "feed" : "head";
  return roll < fishChance + hugChance ? "hug" : "head";
}

export function newWish(state, previous, requested, random = Math.random, options) {
  const tier = levelOf(state);
  const type = !requested ? pickWish(state, previous, random, options)
    : requested === "hug" ? "hug" : requested === "feed" && state.snacks > 0 ? "feed" : "head";
  const { lines, pose } = wishes[type];
  const choices = lines[tier].filter(s => s !== previous?.line);
  return {
    type, tier, pose, line: choices[Math.floor(random() * choices.length)],
    wait: 14000 + tier * 1800,
  };
}

export function thanks(wish, random = Math.random) {
  if (wish.type === "hug") return ["askHug", ["抱住啦，暖呼呼的～", "再靠一小会儿喵～"][Math.floor(random() * 2)]];
  const lines = wish.type === "feed"
    ? ["啊呜！谢谢你喵～", "吃饱啦，分你一颗心！"]
    : ["呼噜呼噜，好舒服呀～", "好暖和，还想再蹭蹭！"];
  const gesture = wish.tier < 1 || random() > .16 * wish.tier ? "careJoy"
    : wish.type === "feed" ? "singleHeart" : "doubleHeart";
  return [gesture, lines[gesture === "careJoy" ? 0 : 1]];
}

// 一次只排一次邀请。被婉拒或没回应都不重试，等下次真实互动后再约。
export function visitClock(random = Math.random) {
  let due = Infinity, tier = -1, coolUntil = 0, armed = false;
  return {
    get due() { return due; },
    arm(now, state, pace, options) {
      const nextTier = clingTier(state, options);
      if (armed && tier === nextTier) return;
      tier = nextTier;
      due = Math.max(coolUntil, now + delayMs(state, random, pace, options));
      armed = true;
    },
    postpone(now) { if (armed) due = Math.max(due, now + 14000); },
    stop(now, rest = 0) {
      armed = false;
      due = Infinity;
      coolUntil = Math.max(coolUntil, now + rest);
    },
    ready(now, idleMs, blocked) {
      return armed && !blocked && now >= due && idleMs >= 16000 && idleMs < 155000;
    },
  };
}

// 距离用实际窗口移动量累计，消除小窗口/高刷新率下的逐帧舍入误差。
// 靠近终点时减速，最后一步不越过目标。速度以 560px 高的桌宠窗口为基准。
export function stride(elapsed, height, blend, remaining, error = 0) {
  const running = Number.isFinite(remaining);
  const scale = Math.min(2, Math.max(.35, height / 560));
  const speed = (running ? 145 : 34) * scale;
  const ease = running ? Math.min(1, Math.sqrt(Math.max(0, remaining) / (30 * scale))) : 1;
  const px = speed * elapsed / 1000 * blend * ease + error;
  const step = Math.min(24, remaining, Math.floor(px));
  return { step, error: px - Math.floor(px) };
}
