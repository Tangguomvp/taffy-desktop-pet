import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { Parser } from "../renderer/vendor/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "../renderer/vendor/jsm/loaders/MMDLoader.js";
import { actionById, gestureDuration, gestureMotion, GESTURE_REST } from "../renderer/actions.mjs";
import { applyMotionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";
import { hugInviteTime, hugReply } from "../renderer/hug-reply.mjs";
import { createActionFade } from "../renderer/fade.mjs";
import { CHAT_ACTIONS } from "../renderer/chat-format.mjs";

const raw = readFileSync(new URL("../models/taffy1883/taffy.pmx", import.meta.url));
const pmx = new Parser().parsePmx(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),true);
const builder = new MMDLoader().meshBuilder;
builder.materialBuilder.build = () => [];
const mesh = builder.build(pmx, "");
const pos = name => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3());
const morph = name => mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]];
const props = () => mesh.getObjectByName("gestureProps");

function frame(id, phase, reply) {
  const action = actionById(id);
  const span = previewElapsed(action, 1);
  const t = span * phase;
  const pose = samplePreviewPose(mesh, action, t, t, span);
  if (reply) {
    pose.gesture = reply.sample(1000 * t);
    pose.gestureName = "askHug";
  }
  applyMotionPose(mesh, pose);
  mesh.updateMatrixWorld(true);
  return pose;
}

test("飞吻的嘴型与爱心错峰，拖动进度或切换动作不会留下道具", () => {
  for (const id of ["blowKiss","askHug","rubEyes"]) assert.ok(CHAT_ACTIONS.includes(id));
  frame("blowKiss", .326);
  assert.ok(morph("う") > .8 && !props()?.visible);
  frame("blowKiss", .61);
  assert.ok(morph("う") === 0 && morph("ウィンク") > .8);
  const heart = mesh.getObjectByName("heart");
  const start = props().position.clone();
  assert.ok(heart.visible && props().visible && !props().children[0].visible);
  frame("blowKiss", .725);
  assert.ok(props().position.y > start.y + .3 && props().position.z > start.z);
  frame("blowKiss", .61);
  assert.ok(props().position.distanceTo(start) < 1e-5);
  frame("rubEyes", .42);
  assert.ok(!props().visible && morph("まばたき") > .95);
  frame("askHug", .48);
  assert.ok(!props().visible && morph("まばたき") === 0);
});

test("主动求抱等满 21 秒仍能从此刻的双手姿势接续，手腕和肩膀不跳帧", () => {
  const span = gestureDuration("askHug");
  const last = new Map();
  for (let ms = 0; ms <= 21200; ms += 20) {
    const at = hugInviteTime(ms);
    const p = at / span;
    if (ms < .49 * span) assert.equal(at, ms);
    else assert.ok(p >= .489 && p <= .691);
    const pose = frame("askHug", p);
    if (ms % 200 === 0) assert.deepEqual(hugReply(at).sample(at), gestureMotion("askHug", p));
    for (const side of ["右","左"]) {
      for (const joint of ["手首","腕D"]) {
        const key = side + joint;
        const current = pos(key);
        if (ms) assert.ok(current.distanceTo(last.get(key)) < .32, key + " " + ms);
        last.set(key, current);
      }
    }
    if (ms > .49 * span) assert.ok(pose.gesture.weight > .95);
  }
});

test("抱抱提前点击也先张手，回应从点击姿态接续，收手时释放", () => {
  const span = gestureDuration("askHug");
  assert.equal(hugReply(span * .92), null);
  for (const p of [.05,.52,.70,.85]) {
    const reply = hugReply(p * span);
    assert.deepEqual(reply.sample(p * span), gestureMotion("askHug",p));
    if (p < .415) assert.deepEqual(reply.sample(span * .4),gestureMotion("askHug",.4));
    assert.deepEqual(reply.sample(reply.duration), GESTURE_REST);
    const middle = reply.sample(reply.duration - 1370);
    assert.ok(middle.smileEyes > .87 && middle.hugHeart > .98);
    assert.ok(middle.pinkyL > middle.indexL);
  }
});

test("回抱全过程双手分开，手腕放松，切换到别的动作后心形随手淡出", () => {
  const span = gestureDuration("askHug");
  for (const p of [.08, .49, .705, .85]) {
    const reply = hugReply(p * span);
    const count = Math.ceil(reply.duration * .06);
    const last = new Map();
    for (let i = 0; i <= count; i++) {
      const t = i * reply.duration / count;
      frame("askHug", t / span, reply);
      for (const side of ["右","左"]) {
        const wrist = pos(side + "手首"), elbow = pos(side + "ひじD");
        const hand = pos(side + "中指１").sub(wrist);
        assert.ok(hand.angleTo(wrist.clone().sub(elbow)) < .4);
        assert.ok(elbow.y < pos(side + "腕D").y - .16);
        if (i) assert.ok(wrist.distanceTo(last.get(side)) < .25);
        last.set(side, wrist);
      }
      assert.ok(pos("左人指先").x - pos("右人指先").x > .17);
    }
  }
  const reply = hugReply(span * .49);
  const pose = frame("askHug", (reply.duration - 1370) / span, reply);
  assert.ok(props().visible && mesh.getObjectByName("heart").visible);
  const fade = createActionFade();
  fade.capture("gesture", pose.gesture, {name:"askHug"});
  const idle = frame("idle",0);
  idle.fade = fade;
  fade.tick(.09);
  idle.gesture = {...GESTURE_REST, hugHeart: pose.gesture.hugHeart * fade.get("gesture").weight};
  applyMotionPose(mesh, idle);
  assert.ok(props().scale.x > .4 && props().scale.x < .6);
  frame("idle",0);
  assert.ok(!props().visible);
});
