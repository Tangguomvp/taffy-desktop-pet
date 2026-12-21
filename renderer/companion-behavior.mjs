// 空闲时只坐一次，临近揉眼和打盹时让出动作通道。
export const SEAT_DELAY = { soon: 25000, normal: 60000, late: 120000 };
export const HAND_DELAY = { short: 350, normal: 650, long: 1000 };
export const TOUCH_SCALE = { precise: .78, normal: 1, wide: 1.28 };

const clamp = n => Math.max(0, Math.min(1, n));
const smooth = p => p * p * (3 - 2 * p);

export function createSeat() {
  let progress = 0, until = 0, served = false, manual = false;
  return {
    get active() { return !!until; },
    get weight() { return smooth(progress); },
    start(now, preview = false) {
      served = true;
      manual = preview;
      until = now + (manual ? 30000 : 22000);
    },
    stop(rearm = false) {
      until = 0;
      if (rearm) served = false;
    },
    tick(now, dt, options, idleMs, busy) {
      const previous = !!until;
      if (!options.autoSeat || now >= until || (!manual && idleMs >= 150000)) until = 0;
      if (options.autoSeat && !served && !busy && idleMs >= SEAT_DELAY[options.seatDelay] && idleMs < 144000) {
        this.start(now);
      }
      progress = clamp(progress + (until ? dt / .86 : -dt / .62));
      return previous !== !!until;
    },
  };
}

// 鼠标越过手臂能舒适够到的范围才走路。到边缘时停步，反向牵手立即解锁。
export function followTarget(delta, height, edge = 0) {
  const zone = Math.max(7, height * .032);
  const remaining = Math.max(0, Math.abs(delta) - zone);
  const direction = Math.sign(delta);
  if (remaining < 1 || direction === edge) return null;
  return { direction, remaining };
}

export function createHold() {
  let reach = 0, curl = 0;
  return {
    side: "R", held: false, offered: false, anchor: null,
    since: 0, until: 0, edge: 0, x: 0, y: 0, dx: 0, dy: 0, pointerId: null,
    get weight() { return smooth(reach); },
    get grip() { return smooth(curl); },
    get active() { return this.held || this.offered; },
    offer(side, now, anchor) {
      this.side = side;
      this.anchor = anchor;
      this.offered = true;
      this.until = now + 6000;
    },
    press(side, now, e) {
      this.side = side;
      this.held = true;
      this.offered = false;
      this.since = now;
      this.pointerId = e.pointerId;
      this.edge = 0;
      this.x = e.clientX;
      this.y = e.clientY;
    },
    release() {
      this.held = this.offered = false;
      this.pointerId = this.anchor = null;
    },
    tick(dt, palm, height) {
      reach = clamp(reach + (this.active ? dt / .43 : -dt / .39));
      curl = clamp(curl + (this.held && reach > .38 ? dt / .36 : -dt / .23));
      const ease = 1 - Math.exp(-dt * 9);
      for (const key of ["x", "y"]) {
        const delta = this.held && palm ? (this[key] - palm[key]) / Math.max(1, height) : 0;
        this["d" + key] += (Math.max(-.14, Math.min(.14, delta)) - this["d" + key]) * ease;
      }
    },
  };
}
