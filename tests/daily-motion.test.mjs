import test from "node:test";
import assert from "node:assert/strict";
import { actionById } from "../renderer/actions.mjs";
import { sampleIdleMotion, sampleWalkMotion } from "../renderer/motion.mjs";
import { createActionFade } from "../renderer/fade.mjs";
import { samplePlayPose } from "../renderer/play-stage.mjs";
import { armStagesForPose, previewElapsed, sampleActionPose } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";

const face = {
  morphTargetDictionary: { "ウィンク": 0, "笑い": 1, "まばたき": 2 },
  morphTargetInfluences: [0, 0, 0],
};
function sample(id, phase) {
  const action = actionById(id);
  const span = previewElapsed(action, 1);
  return samplePreviewPose(face, action, span * phase, span * phase, span);
}

test("招手、比耶、摸脸和日常反应的表情只在动作的重音出现", () => {
  for (const [id, p, index] of [
    ["wave", .418, 1], ["peace", .478, 0], ["touch", .51, 1], ["tilt", .48, 0],
    ["bow", .46, 1], ["nod", .29, 2], ["lookAround", .493, 2],
  ]) {
    sample(id, .1);
    assert.ok(face.morphTargetInfluences[index] < .03, id);
    sample(id, p);
    assert.ok(face.morphTargetInfluences[index] > .8, id);
    sample(id, .88);
    assert.equal(face.morphTargetInfluences[index], 0, id);
  }
});

test("猜拳亮出手势后会重新睁眼，定格不会锁住眨眼表情", () => {
  for (const id of ["rock", "paper", "scissors"]) {
    for (const p of [0, .36, .55, .74, 1]) {
      samplePlayPose(face, id, p, 0);
      const wink = face.morphTargetInfluences[0];
      assert.ok(p === .36 ? wink > .9 : wink === 0, id);
    }
  }
});

test("垂手随呼吸和步伐微微收放，肩带随摆臂反向起伏", () => {
  const rest = sampleIdleMotion(1);
  assert.ok(Math.abs(rest.indexR) < Math.abs(rest.pinkyR));
  assert.notEqual(rest.pinkyR, sampleIdleMotion(3).pinkyR);
  for (const brisk of [false, true]) {
    const side = sampleWalkMotion(.16, 1, brisk);
    assert.ok(side.pinkyR < side.pinkyL && side.shoulderR < side.shoulderL);
    const still = sampleWalkMotion(.16, 0, brisk);
    assert.ok(still.shoulderR === 0 && still.pinkyL === 0);
  }
  const stage = armStagesForPose(sample("walk", .24))[0];
  assert.ok(stage.fingerMotion.R.pinky < stage.fingerMotion.L.pinky);
});

test("鞠躬点头等身体动作逐指放松，动作打断时手型按原强度淡出", () => {
  for (const id of ["bow", "nod", "shake", "tilt", "lookAround"]) {
    const pose = sample(id, .35);
    const [stage] = armStagesForPose(pose);
    assert.ok(!stage.solved && stage.weight > .5, id);
    const offsets = stage.fingerMotion.R;
    assert.ok(Math.abs(offsets.index) < Math.abs(offsets.pinky), id);
    const fade = createActionFade();
    fade.capture("body", pose.body, {name: id});
    fade.tick(.09);
    const [tail] = armStagesForPose({...sampleActionPose(null, 0, 0), fade});
    assert.deepEqual(tail.fingerMotion, stage.fingerMotion);
    assert.ok(Math.abs(tail.weight - .5 * stage.weight) < 1e-5);
    assert.equal(armStagesForPose(sample(id, 1)).length, 0);
  }
});

test("跺脚先攥拳，踩下后肩放松，指节逐步松开", () => {
  const prep = sample("stomp", .2), hit = sample("stomp", .44), after = sample("stomp", .71);
  assert.ok(prep.stomp.shoulderR > hit.stomp.shoulderR);
  assert.ok(hit.stomp.shoulderR > after.stomp.shoulderR && after.stomp.shoulderR < 0);
  assert.equal(hit.stomp.fist, 1);
  assert.ok(prep.stomp.indexR < hit.stomp.indexR && after.stomp.indexR < hit.stomp.indexR);
  assert.ok(after.stomp.fist < hit.stomp.fist);
  assert.deepEqual(armStagesForPose(sample("stomp", 1)), []);
});
