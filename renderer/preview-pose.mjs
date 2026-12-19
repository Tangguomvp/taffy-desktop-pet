import { sampleActionPose } from "./pose.mjs";
import { EMOTIONS, EMOTION_POSE } from "./expressions.mjs";
import { heartExpression } from "./heart-gestures.mjs";

// 离线预览和动作演示用同一套表情节奏，切换动作时清空上一帧的表情。
export function samplePreviewPose(mesh, action, elapsed, time, span) {
  const pose = sampleActionPose(action, elapsed, time);
  const mood = action.emotion || ({ stomp: "angry", walk: "smile" })[action.kind] || "idle";
  const w = ["idle", "walk"].includes(action.kind) ? 1 : Math.max(0, Math.min(1, elapsed * 6, (span - elapsed) * 6));
  pose.expression = {};
  for (const [k, value] of Object.entries(EMOTION_POSE[mood] || {})) pose.expression[k] = value * w;
  pose.time = time;
  if (mesh.morphTargetInfluences) {
    mesh.morphTargetInfluences.fill(0);
    const pout = pose.gesture.kissPout || 0;
    const lips = mesh.morphTargetDictionary["う"];
    if (lips != null && pout) mesh.morphTargetInfluences[lips] = .91 * pout;
    for (const [name, weight] of Object.entries(EMOTIONS[mood]?.morphs || {})) {
      const index = mesh.morphTargetDictionary[name];
      if (index != null) mesh.morphTargetInfluences[index] = weight * w * (name === "にこり" ? 1 - pout : 1);
    }
    const smileEyes = Math.max(pose.gesture.smileEyes || 0, pose.spin.smileEyes || 0, pose.body.smileEyes || 0);
    const smileIndex = mesh.morphTargetDictionary["笑い"];
    if (smileEyes && smileIndex != null) mesh.morphTargetInfluences[smileIndex] = smileEyes;
    const winkIndex = mesh.morphTargetDictionary["ウィンク"];
    if (pose.body.wink && winkIndex != null) mesh.morphTargetInfluences[winkIndex] = pose.body.wink;
    heartExpression(pose.gesture, (name, value) => {
      const index = mesh.morphTargetDictionary[name];
      if (index != null) mesh.morphTargetInfluences[index] = value;
    });
    const close = Math.max(pose.body.eyeClose || 0, pose.gesture.eyeClose || 0);
    if (close > 0) {
      for (const name of ["まばたき", "眨眼", "blink"]) {
        const index = mesh.morphTargetDictionary[name];
        if (index != null) mesh.morphTargetInfluences[index] = close;
      }
    }
  }
  return pose;
}
