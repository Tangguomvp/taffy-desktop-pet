import test from "node:test";
import assert from "node:assert/strict";
import { BODY_PACK } from "../renderer/body-pack.mjs";
import { ARM_IK } from "../renderer/arm-ik.mjs";
import { getLegRig, setLegRig } from "../renderer/motion.mjs";

const sample = (id, p) => BODY_PACK.find(a => a.id === id).sampler(p);
const sides = ["R", "L"];
const norm = Math.hypot;

test("五个身体动作有完整的准备与收势，左右腕在可达范围内", () => {
  assert.equal(BODY_PACK.length, 5);
  for (const {id, hands, sampler, phase} of BODY_PACK) {
    for (const p of [-1, 0, 1, 2]) {
      assert.ok(Object.values(sampler(p)).every(x => x === 0), id + "@" + p);
    }
    assert.ok(Object.values(sampler(phase)).some(x => Math.abs(x) > .2));
    let prev = sampler(0);
    for (let i = 1; i <= 500; i++) {
      const pose = sampler(i / 500);
      for (const [name, value] of Object.entries(pose)) {
        assert.ok(Number.isFinite(value) && Math.abs(value - prev[name]) < .18, id + " " + name + "@" + i);
      }
      prev = pose;
      if (hands && pose.handW > .001) {
        for (const side of sides) {
          const { shoulder, upperLen, foreLen } = ARM_IK[side];
          const { x, y, z } = hands[side];
          const dx = side === "R" ? pose.handDX : pose.handDXL;
          const dy = side === "R" ? pose.handDY : pose.handDYL ?? pose.handDY;
          const dz = side === "R" ? pose.handDZ : pose.handDZL ?? pose.handDZ;
          const distance = norm(x + dx - shoulder.x, y + dy - shoulder.y, z + dz - shoulder.z);
          assert.ok(distance < upperLen + foreLen - .05, id + " " + side + "@" + i + " d=" + distance);
        }
      }
    }
  }
});

test("单脚平衡抬左腿，屈膝礼下沉，踢踏步交替点脚", () => {
  const balance = sample("balance", .5);
  assert.ok(balance.armOpen > .64 && balance.kneeL < -.94 && balance.centerX < -.33);
  const curtsy = sample("curtsy", .5);
  assert.ok(curtsy.centerY < -.3 && curtsy.armZR < -.15 && curtsy.armZL > .15);
  const kicks = Array.from({length: 181}, (_, i) => sample("shuffle", i / 180));
  for (const s of sides) {
    const k = kicks.filter(p => p["knee" + s] < -.55);
    assert.ok(k.length > 12);
    assert.ok(k.every(p => (s === "R" ? 1 : -1) * p.centerX > .13));
  }
});

test("喷嚏先仰头再用双手遮住，指天舞左手固定在腰侧", () => {
  const inhale = sample("sneeze", .33);
  const sneeze = sample("sneeze", .5);
  assert.ok(inhale.headX < -.1 && sneeze.headX > .1 && sneeze.handW > .99);
  assert.equal(inhale.eyeClose, 0);
  assert.equal(sneeze.eyeClose, 1);
  assert.equal(sample("sneeze", .75).eyeClose, 0);
  const beats = Array.from({length: 101}, (_, i) => sample("groove", .25 + i * .005));
  assert.ok(beats.every(p => p.handW > .99 && p.handDYL === 0 && p.handDZL === 0));
  const ys = beats.map(p => p.handDY);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 2);
  const { hands } = BODY_PACK.find(a => a.id === "groove");
  assert.ok(hands.fingerR(sample("groove", .49)).y > .8);
  assert.ok(hands.fingerR(sample("groove", .35)).y < -.3);
});

test("身体动作让 1883 的支撑脚贴地，滑步与抬腿时都不钻地", t => {
  const old = getLegRig();
  t.after(() => setLegRig(old.upper, old.lower));
  setLegRig(2.629, 2.771);
  for (const { id, sampler } of BODY_PACK) {
    for (let frame = 0; frame <= 300; frame++) {
      const pose = sampler(frame / 300);
      const floor = Math.min(...sides.map(s => {
        const hip = pose["leg" + s];
        const shin = hip + pose["knee" + s];
        const pitch = -pose["foot" + s] - shin;
        const soleY = .97 + pose.centerY + 2.629 * (1 - Math.cos(hip)) + .019 * Math.sin(hip)
          + 2.771 * (1 - Math.cos(shin)) - .236 * Math.sin(shin) - .967 * Math.cos(pitch);
        return soleY - Math.max(1.1 * Math.sin(pitch), -.66 * Math.sin(pitch));
      }));
      assert.ok(Math.abs(floor) < .055, id + "@" + frame + " 接地误差 " + floor);
    }
  }
});
