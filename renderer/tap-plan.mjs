// 点击的升级逻辑（纯函数，可单测）。
//
// 原来的写法是"先播 tap 音效，再判断要不要升级成跺脚/转圈"——结果第 5 次点击时
// 「谢谢喵」已经开播，紧接着又被跺脚的「不不不」顶掉，中间有几十毫秒叠在一起，
// 听起来就是两个声音打架。
//
// 现在改成：**先算出这一次点击到底该做什么，再只播那一个 cue**。
//
// cue 的含义很严格：**onTap 需要自己播的那个声音**。null 表示"这一支的声音由
// 它触发的动作自己负责"，别在这里再播一次——
//   · spin  → startSpin 里有 swoosh
//   · stomp → startStomp 里有 stomp 台词（而且走路撞墙也会调 startStomp，
//             所以那句台词必须留在 startStomp 里，不能挪到 onTap）
//
// kind:  spin  = 双击转圈
//        stomp = 连点 5 次的跺脚
//        warn  = 连点 3~4 次的收费警告
//        speak = 普通点一下

export const DOUBLE_TAP_MS = 340;
export const POKE_WINDOW_MS = 7000;
export const STOMP_AT = 5;
export const WARN_AT = 3;

export function planTap({ now, lastTap = 0, pokeStreak = 0, lastPokeAt = 0 }) {
  // 双击：跳回转圈，并清零 lastTap，免得第三下又被算成双击
  if (lastTap > 0 && now - lastTap < DOUBLE_TAP_MS) {
    return {
      kind: "spin",
      cue: null, // 转圈播 swoosh，不播台词
      next: { lastTap: 0, pokeStreak, lastPokeAt },
    };
  }

  const streak = now - lastPokeAt < POKE_WINDOW_MS ? pokeStreak + 1 : 1;
  const next = { lastTap: now, pokeStreak: streak, lastPokeAt: now };

  // 跺脚的台词由 startStomp 播，这里给 null，否则一次点击会播两遍
  if (streak >= STOMP_AT) return { kind: "stomp", cue: null, next };
  if (streak >= WARN_AT) return { kind: "warn", cue: "tap", next };
  return { kind: "speak", cue: "tap", next };
}
