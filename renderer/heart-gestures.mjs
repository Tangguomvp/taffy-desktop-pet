import { SINGLE_HEART, SINGLE_HAND } from "./single-heart.mjs";
import { DOUBLE_HEART, DOUBLE_HAND } from "./double-heart.mjs";

export const HEART_GESTURES = [DOUBLE_HEART, SINGLE_HEART];
export const HEART_HANDS = { doubleHeart: DOUBLE_HAND, singleHeart: SINGLE_HAND };

// 眨眼只占动作的一拍，脸颊的红晕在合手时慢慢加深。
export function heartExpression(motion, apply) {
  if (!motion) return;
  if (motion.wink > 0) apply("ウィンク", Math.min(1, motion.wink));
  if ("wink" in motion && motion.weight > 0) apply("照れ", Math.min(.58, .36 * motion.weight + .22 * motion.wink));
}
