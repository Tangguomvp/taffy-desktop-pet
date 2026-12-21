// 和旧游戏、陪伴偏好共用设置文件。触发频率与自动开启是两个独立的选择。
export const DAY_SWITCHES = ["magicDraw", "waveHello", "petCamera", "dailyWishes", "focusTimer", "breakReminder"];
export const DAY_CHOICES = {
  drawLevel: { soft:"宽松", normal:"标准", strict:"精准" },
  waveSense: { soft:"不易触发", normal:"自然", eager:"灵敏" },
  photoStyle: { sakura:"樱花相纸", night:"星夜相纸", clear:"透明背景" },
  photoPose: { doubleHeart:"双手比心", singleHeart:"单手比心", peace:"剪刀手", kittenPaws:"喵喵挠", current:"当前动作" },
  wishLevel: { easy:"轻松", normal:"标准", rich:"丰富" },
  focusLength: { 5:"5 分钟", 15:"15 分钟", 25:"25 分钟", 45:"45 分钟", 60:"60 分钟" },
  breakEvery: { 20:"20 分钟", 40:"40 分钟", 60:"1 小时", 90:"1 个半小时" },
  breakKind: { rotate:"轮流提醒", water:"喝点水", look:"看看远处", stretch:"舒展一下" },
};
export const DAY_DEFAULTS = {
  magicDraw:true, drawLevel:"normal", waveHello:true, waveSense:"normal",
  petCamera:true, photoStyle:"sakura", photoPose:"doubleHeart",
  dailyWishes:true, wishLevel:"normal",
  focusTimer:true, focusLength:"25", breakReminder:false, breakEvery:"40", breakKind:"rotate",
};
