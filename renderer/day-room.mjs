import { createDayClock, breakCues } from "./day-clock.mjs";
import { noteWish } from "./daily-wishes.mjs";
import { createMagicTrail } from "./magic-trail.mjs";
import { capturePet } from "./pet-camera.mjs";

const replies = {
  heart: ["doubleHeart","收到你的心啦，这一颗是给你的～"],
  circle: ["spin","画了一个圈？那小菲也转一个！"],
  star: ["twinkle","接住啦！送你一颗闪闪的小星星～"],
  hello: ["wave","看到你在打招呼啦！我在这边喵～"],
};

// 窗口和骨骼动作的抢占策略由 pet.js 统一管理，此处只处理小屋的状态和触发时机。
export function createDayRoom({ ready, prepare, play, message, onExit, onFocusChange, shotPose, scene, renderer, camera }) {
  let options = {}, nextTick = 0, photo = null, saving = false, toastTimeout;
  const clock = createDayClock();
  const focusPill = document.getElementById("focusPill");
  const toast = document.getElementById("dayToast");
  const tools = document.getElementById("dayTools");
  const btn = action => tools.querySelector('[data-act="day-'+action+'"]');
  function celebrate(type, detail) {
    const stamp = noteWish(type, options, detail);
    if (stamp) {
      toast.hidden = false;
      toast.textContent = stamp.line;
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => { toast.hidden = true; }, 3800);
    }
  }
  const trail = createMagicTrail({
    onExit,
    onMatch(type) {
      if (options.magicDraw && replies[type]) {
        celebrate("draw");
        play(...replies[type]);
      }
    },
  });

  function paint() {
    const view = clock.view();
    focusPill.hidden = !view.active || trail.active || !ready("label");
    if (view.active) {
      const text = (view.paused ? "暂停 " : "专注 ") + view.label;
      if (focusPill.textContent !== text) focusPill.textContent = text;
    }
    const label = !view.active ? "专注" : view.paused ? "继续" : "暂停";
    if (btn("focus").textContent !== label) {
      btn("focus").textContent = label;
      onFocusChange?.();
    }
  }
  function configure(next) {
    options = next;
    clock.configure(options);
    if (!next.magicDraw) trail.cancel();
    if (!next.waveHello) trail.resetWave();
    if (!next.petCamera) photo = null;
    if (!next.dailyWishes) toast.hidden = true;
    btn("draw").hidden = !next.magicDraw;
    btn("photo").hidden = !next.petCamera;
    btn("focus").hidden = !next.focusTimer;
    tools.hidden = !next.magicDraw && !next.petCamera && !next.focusTimer;
    paint();
  }
  function command(cmd) {
    if (cmd === "day-focus" || cmd === "day-stop") {
      if (clock.command(cmd === "day-stop" ? "stop" : "toggle")) {
        if (clock.quiet) prepare("focus");
        paint();
      }
      return;
    }
    if (!ready("user") || saving) return;
    if (cmd === "day-draw" && options.magicDraw) {
      if (trail.active) return;
      prepare("draw");
      trail.start(options.drawLevel);
      paint();
    } else if (cmd === "day-wave" && options.waveHello) {
      play(...replies.hello);
    } else if (cmd === "day-break" && options.breakReminder) {
      play(...breakCues[options.breakKind === "rotate" ? "water" : options.breakKind]);
    } else if (cmd === "day-photo" && options.petCamera && !photo && !trail.active) {
      const due = options.photoPose === "current" ? performance.now() : shotPose(options.photoPose);
      if (Number.isFinite(due)) photo = {due, style:options.photoStyle, posed:options.photoPose !== "current"};
    }
  }
  async function savePhoto(request) {
    saving = true;
    try {
      const bytes = await capturePet(renderer, scene, camera, {photoStyle:request.style});
      if (!options.petCamera) return;
      const result = await window.pet.savePetPhoto(bytes);
      if (result === "saved") {
        celebrate("photo");
        message("新照片收好啦！下次换套衣服再拍吧～");
      } else if (result !== "cancel") message("照片没保存成功，换个位置再试试吧。");
    } catch {
      message("这张没拍好，请再试一次。");
    } finally { saving = false; }
  }
  return {
    configure, command, celebrate,
    get quiet() { return clock.quiet; },
    get drawing() { return trail.active; },
    get busy() { return trail.active || saving || !!photo; },
    cancel() {
      photo = null;
      trail.cancel();
      trail.resetWave();
    },
    motion(event) {
      if (!options.waveHello || event.buttons || event.clientY > innerHeight * .275 || !ready("wave") || this.busy) {
        trail.resetWave();
        return;
      }
      if (trail.wave(event.clientX, event.clientY, performance.now(), innerWidth, innerHeight, options.waveSense)) {
        celebrate("wave");
        play(...replies.hello);
      }
    },
    tick(now) {
      if (now < nextTick) return;
      nextTick = now + 350;
      const cue = clock.poll(!this.busy && ready("rest"));
      if (cue) {
        if (cue.type === "focus") celebrate("focus");
        play(cue.action, cue.line);
      }
      paint();
    },
    // 低帧率下首个越过快门时刻的帧，仍采样手指已合拢、眨眼到位的那一拍。
    poseTime(now) { return photo?.posed ? Math.min(now, photo.due) : now; },
    afterFrame(now) {
      if (!photo || now < photo.due) return;
      const request = photo;
      photo = null;
      savePhoto(request);
    },
    snapshot() {
      return { drawing:trail.active, photo:!!photo || saving, focus:clock.view() };
    },
  };
}
