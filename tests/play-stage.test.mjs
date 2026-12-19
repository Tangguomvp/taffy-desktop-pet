import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS } from "../renderer/actions.mjs";
import { armStagesForPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";
import { samplePlayPose } from "../renderer/play-stage.mjs";

const stages = (id, p) => armStagesForPose(samplePlayPose({}, id, p, 0.4));

test("游乐屋猜拳单独驱动右手，举起、定格、收回并释放手指", () => {
  for (const [id, shape] of [["rock", "fist"], ["paper", "open"], ["scissors", "peace"]]) {
    assert.deepEqual(stages(id, 0), []);
    const [show] = stages(id, 0.5);
    assert.equal(show.shape.R, shape);
    assert.equal(show.solved.L, null);
    assert.ok(show.solved.R && show.palm.R.z > 0.9);
    assert.equal(show.weight, 1);
    for (const p of [0.25, 0.75]) assert.deepEqual(stages(id, p), [show]);
    for (const p of [0.06, 0.94]) {
      const [transition] = stages(id, p);
      assert.ok(transition.weight > 0 && transition.weight < 1);
    }
    assert.deepEqual(stages(id, 1), []);
  }
  assert.deepEqual(stages("idle", 0), []);
});

test("小游戏压缩或拉长时间时保留所有现有动作的动作预览节奏", () => {
  for (const action of ACTIONS) {
    const duration = previewElapsed(action, 1);
    for (const phase of [0, 0.41, 0.88, 1]) {
      const expected = samplePreviewPose({}, action, duration * phase, 1, duration);
      assert.deepEqual(samplePlayPose({}, action.id, phase, 1), expected, action.id);
    }
  }
});
