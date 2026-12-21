// 只选择已经过手指、肩部校准的动作。姿势播放、打断、恢复仍由桌宠统一管理。
const characters = {
  clingy: {
    idle: ["lean", "listen", "hairTuck"], face: "blush", name: "想贴贴",
    head: [["tilt", "蹭蹭手心，再摸一下嘛～"], ["touch", "这边的耳朵也要！"]],
    body: [["kittenPaws", "抓住你啦，陪我一会儿喵～"], ["tilt", "往你这边挪一点点。"]],
    feed: [["nod", "你喂的那一口最香！"], ["singleHeart", "最后一口，分你一半～"]],
    hug: ["再靠一小会儿嘛～", "抱紧啦，这里好暖和。"],
    hold: ["爪爪借给你，不急着还～", "勾住你的手指啦！"],
    game: ["靠在一起玩，好开心呀～", "下一局还要挨着你。"],
  },
  shy: {
    idle: ["hairTuck", "weightShift", "listen"], face: "blush", name: "害羞",
    head: [["touch", "咦，耳朵尖也红了吗？"], ["tilt", "唔……其实还想再摸摸。"]],
    body: [["peekaboo", "先躲一下，再偷偷看你。"], ["touch", "你凑得好近呀……"]],
    feed: [["nod", "那我就……小小咬一口。"], ["touch", "嘴角有鱼屑吗？"]],
    hug: ["让小菲藏一会儿脸嘛。", "心跳声……你听见啦？"],
    hold: ["先牵一根手指，好吗？", "手心有点热……嘿嘿。"],
    game: ["偷偷给你加油了喵。", "下次还可以一起玩吗？"],
  },
  lively: {
    idle: ["toeTap", "hum", "shrug"], face: "omega", name: "雀跃",
    head: [["peace", "满格啦！再送你一个耶～"], ["kittenPaws", "摸摸开关，启动！"]],
    body: [["highFive", "嘿，来碰个爪！"], ["peekaboo", "喵！被你找到啦！"]],
    feed: [["cheer", "小鱼干补给，收到！"], ["nod", "啊呜！脆脆的，好香～"]],
    hug: ["抱抱充电，一下就满啦！", "接住一只扑过来的小菲！"],
    hold: ["牵好啦，一二一！", "小爪爪集合，出发！"],
    game: ["刚刚那一下，太精彩啦！", "下一局也一起冲呀！"],
  },
  lazy: {
    idle: ["weightShift", "lean", "listen"], face: "omega", name: "懒洋洋",
    head: [["tilt", "呼噜……就这样别动喵。"], ["nod", "嗯嗯，舒服得想打盹。"]],
    body: [["tilt", "嗯？我有在听哦。"], ["nod", "醒着呢，尾巴作证。"]],
    feed: [["nod", "慢慢嚼，香味能留久一点～"], ["tilt", "啊——投喂成功。"]],
    hug: ["找到最软的枕头了～", "靠一下……就一下下。"],
    hold: ["手心借我当小枕头吧。", "暖烘烘的，都不想松爪了。"],
    game: ["歇一小会儿，再一起玩～", "呼，玩得好满足。"],
  },
  gentle: {
    idle: ["listen", "hum", "hairTuck"], face: "smile", name: "安心",
    head: [["singleHeart", "谢谢你，回你一颗小心心。"], ["tilt", "轻轻的，像一阵小风。"]],
    body: [["wave", "我在呢，慢慢说。"], ["nod", "今天也辛苦啦。"]],
    feed: [["nod", "谢谢投喂，你也要好好吃饭哦。"], ["singleHeart", "喜欢这份小点心～"]],
    hug: ["把今天的疲惫交给小菲吧。", "轻轻拍两下，抱好啦。"],
    hold: ["牵着手，慢慢来。", "你的小指就交给我吧。"],
    game: ["一起玩就很开心了。", "谢谢你陪小菲玩呀。"],
  },
};

// 即时反应可以眨眼，后续心情用睁眼表情，避免长时间闭眼、抢占动作神态。
const touches = {
  cheek: ["touch", "脸颊软软的吧～", "这边也戳一下？"],
  nose: ["tilt", "碰鼻尖，叮～", "鼻子痒痒的！"],
  hair: ["tilt", "发尾也顺一顺嘛。", "这缕头发总是翘起来。"],
  hand: ["kittenPaws", "小肉垫给你碰一下。", "喵，碰到爪爪了～"],
  highFive: ["highFive", "啪！默契满分！", "下次还要这么准哦！"],
  kiss: ["blowKiss", "接好这颗小心心～", "啾，飞到你那边啦！"],
  seat: ["nod", "这里刚好能坐一只猫。", "在这里陪你一会儿～"],
  outfit: ["curtsy", "裙摆转一转，好看吗？", "换好啦，请看这边～"],
};

const strengths = {
  soft: { peak: .38, duration: 18000, idleChance: .32 },
  normal: { peak: .61, duration: 33000, idleChance: .53 },
  rich: { peak: .82, duration: 48000, idleChance: .73 },
};

export function createMind({ now = () => performance.now(), random = Math.random } = {}) {
  let profile, pulse, lastIdle;
  const last = new Map();
  function reset() {
    profile = pulse = lastIdle = null;
    last.clear();
  }

  function select(options) {
    const id = options?.personality;
    const character = Object.hasOwn(characters, id) ? characters[id] : null;
    if (profile !== character) {
      reset();
      profile = character;
    }
    if (!character) return null;
    const strength = options.emotionStrength;
    return Object.hasOwn(strengths, strength) ? strengths[strength] : strengths.normal;
  }

  function mood(options) {
    const style = select(options);
    if (!style || !pulse) return null;
    const t = Math.max(0, (now() - pulse.start) / style.duration);
    if (t >= 1) {
      pulse = null;
      return null;
    }
    const intensity = pulse.peak * (1 - t * t * (3 - 2 * t));
    return { name: pulse.name, emotion: pulse.emotion, intensity };
  }

  function react(type, options, detail = {}) {
    const style = select(options);
    if (!style) return null;
    let action, line, name = profile.name, emotion = profile.face;
    // 同类反馈交替，两次连续摸头不会总说同一句。
    const index = last.has(type) ? 1 - last.get(type) : Number(random() >= .5);
    if (type === "head" || type === "feed" || type === "body") {
      [action, line] = profile[type][index];
      if (type === "feed") { name = "满足"; emotion = "omega"; }
    } else if (type === "hold" || type === "hug" || type === "game") {
      line = profile[type][index];
      if (type === "game") {
        action = detail.won ? "cheer" : "nod";
        name = detail.won ? "雀跃" : "期待";
        emotion = detail.won ? "omega" : "smile";
      } else {
        action = type === "hold" ? "pinkyPromise" : "doubleHeart";
        name = type === "hug" ? "心里暖暖" : "安心";
        emotion = profile === characters.gentle ? "smile" : "blush";
      }
    } else if (Object.hasOwn(touches, type)) {
      action = touches[type][0];
      line = touches[type][1 + index];
      if (type === "kiss" || type === "cheek") { name = "害羞"; emotion = "blush"; }
      if (type === "highFive") { name = "雀跃"; emotion = "omega"; }
    } else return null;
    last.set(type, index);
    const lingering = mood(options)?.intensity ?? 0;
    const peak = Math.min(1, style.peak + lingering * .18 + (detail.requested ? .06 : 0));
    pulse = { start: now(), name, emotion, peak };
    const face = type === "highFive" || (type === "game" && detail.won) ? "happy"
      : type === "kiss" || (profile === characters.lively && type === "head") ? "wink" : emotion;
    return { line, emotion: face, action, intensity: peak };
  }

  // 不改变播放频率；未命中时交回原来的待机动作袋。
  function idle(options) {
    const style = select(options);
    if (!style) return null;
    const state = mood(options);
    if (random() >= style.idleChance + (state?.intensity ?? 0) * .18) return null;
    const choices = profile.idle.filter(id => id !== lastIdle);
    lastIdle = choices[Math.floor(random() * choices.length)];
    return lastIdle;
  }

  return { react, idle, mood, reset };
}
