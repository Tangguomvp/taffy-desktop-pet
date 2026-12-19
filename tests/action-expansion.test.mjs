import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { ACTIONS, EXTRA_ACTIONS, CUTE_ACTIONS, HEART_ACTIONS, INTERACTION_ACTIONS, ACTION_GROUPS, IDLE_MOTION_IDS, createIdlePicker, actionById } from "../renderer/actions.mjs";
import { CHAT_ACTIONS, parseChatReply } from "../renderer/chat-format.mjs";
import { sampleActionPose, previewElapsed } from "../renderer/pose.mjs";
import { samplePreviewPose } from "../renderer/preview-pose.mjs";
import { updateActionProps } from "../renderer/action-props.mjs";

test("删除原 09 后，旧的聊天标签不再触发手势，两个比心和指尖星光仍可用", () => {
  assert.equal(actionById("loveSign"), null);
  assert.equal(CHAT_ACTIONS.includes("loveSign"), false);
  assert.equal(parseChatReply("ACTION:loveSign\n喵").action, "");
  assert.equal(ACTIONS[8].id, "twinkle");
  for (const id of ["doubleHeart", "singleHeart", "twinkle"]) {
    assert.ok(actionById(id) && CHAT_ACTIONS.includes(id));
  }
});

test("32 actions have unique IDs and each belongs to one category", () => {
  assert.equal(ACTIONS.length, 32);
  assert.equal(new Set(ACTIONS.map(a => a.id)).size, ACTIONS.length);
  assert.equal(EXTRA_ACTIONS.length, 10);
  assert.equal(CUTE_ACTIONS.length, 3);
  assert.equal(HEART_ACTIONS.length, 2);
  assert.deepEqual(ACTIONS.slice(29).map(a => a.id), ["blowKiss", "askHug", "rubEyes"]);
  assert.deepEqual(ACTION_GROUPS.find(a => a.id === "cute").items, [...HEART_ACTIONS, ...CUTE_ACTIONS, ...INTERACTION_ACTIONS]);
  assert.deepEqual(ACTION_GROUPS.find(a => a.id === "new").items, [...INTERACTION_ACTIONS, ...HEART_ACTIONS, ...CUTE_ACTIONS, ...EXTRA_ACTIONS]);
  const ids = items => items.map(a => a.id).sort();
  assert.deepEqual(ids(ACTION_GROUPS.slice(2).flatMap(g => g.items)), ids(ACTIONS));
  for (const action of [...HEART_ACTIONS, ...CUTE_ACTIONS, ...EXTRA_ACTIONS, ...INTERACTION_ACTIONS]) {
    assert.equal(actionById(action.id), action);
    assert.ok(action.phase > 0 && action.phase < 1);
    assert.ok(previewElapsed(action, 1) > 0);
  }
});

test("each idle motion is played once per round without adjacent repeats", () => {
  assert.equal(IDLE_MOTION_IDS.length, 7);
  let seed = 3;
  const pick = createIdlePicker(() => (seed = seed * 16807 % 2147483647) / 2147483647);
  let last;
  for (let i = 0; i < 50; i++) {
    const round = Array.from(IDLE_MOTION_IDS, pick);
    assert.notEqual(round[0], last);
    assert.deepEqual(new Set(round), new Set(IDLE_MOTION_IDS));
    last = round.at(-1);
  }
});

test("chat actions are whitelisted and keep camel case and reply text", () => {
  for (const id of CHAT_ACTIONS) {
    const answer = parseChatReply("EMOTION:happy\nACTION:" + id.toUpperCase() + "\n好呀！");
    assert.equal(answer.action, id);
    assert.equal(answer.text, "好呀！");
    assert.ok(actionById(id));
  }
  assert.equal(parseChatReply("ACTION:groove\n好呀！").action, "");
});

test("sneeze closes eyes for the beat then clears the blink", () => {
  const mesh = { morphTargetInfluences: [0], morphTargetDictionary: { blink: 0 } };
  const action = actionById("sneeze");
  const span = previewElapsed(action, 1);
  samplePreviewPose(mesh, action, span * action.phase, 0, span);
  assert.ok(mesh.morphTargetInfluences[0] > 0.85);
  samplePreviewPose(mesh, action, span, 0, span);
  assert.equal(mesh.morphTargetInfluences[0], 0);
});

test("gesture props follow both hands in model space, fade on interruption and disappear at rest", () => {
  const mesh = new THREE.Group();
  mesh.rotation.y = Math.PI / 3;
  mesh.position.x = 4;
  const bones = ["左中指１", "右中指１", "右人指先"].map(name => {
    const b = new THREE.Bone();
    b.name = name;
    mesh.add(b);
    return b;
  });
  mesh.skeleton = new THREE.Skeleton(bones);
  const at = id => {
    const action = actionById(id);
    return sampleActionPose(action, previewElapsed(action, action.phase), 0);
  };
  updateActionProps(mesh, at("offer"));
  const props = mesh.getObjectByName("gestureProps");
  assert.ok(props.visible && props.children[0].visible);
  bones[1].position.x += 2;
  updateActionProps(mesh, at("offer"));
  assert.ok(Math.abs(props.position.x - 1) < 1e-5);
  updateActionProps(mesh, { fade: { get: () => ({ spec: { name: "offer", progress: 0.55 }, weight: 0.5 }) } });
  assert.equal(props.scale.x, 0.5);
  for (const id of ["eureka", "highFive"]) {
    updateActionProps(mesh, at(id));
    assert.ok(props.visible && !props.children[0].visible);
  }
  updateActionProps(mesh, sampleActionPose(null, 0, 0));
  assert.ok(!props.visible);
  assert.equal(mesh.children.length, 4);
});
