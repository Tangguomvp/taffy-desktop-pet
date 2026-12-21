function advanceWithinWorkArea(bounds, area, direction, distance) {
  const dir = direction < 0 ? -1 : 1;
  const step = Math.max(0, Number(distance) || 0) * dir;
  const minX = area.x;
  const maxX = area.x + Math.max(0, area.width - bounds.width);
  const x = Math.max(minX, Math.min(maxX, Math.round(bounds.x + step)));
  const hitEdge = (dir < 0 && x === minX) || (dir > 0 && x === maxX);
  // 距离下一面墙（沿行走方向）的像素数；用于渲染端的"边界感"头偏转
  const distToEdge = dir < 0 ? x - minX : maxX - x;
  return { x, movedX: x - bounds.x, direction: hitEdge ? -dir : dir, hitEdge, distToEdge };
}

// 只取出发时鼠标的横坐标，停在手边。跨屏、已经在身边或用户特意摆在屏幕外时原地撒娇。
function approachDistance(bounds, area, point) {
  const x = bounds.x, w = bounds.width, right = area.x + area.width;
  if (!point || x < area.x || x + w > right ||
      point.x < area.x || point.x >= right || point.y < area.y || point.y >= area.y + area.height) return 0;
  const dx = point.x - (x + w / 2);
  const gap = Math.max(66, w * 0.45);
  const room = dx < 0 ? x - area.x : right - (x + w);
  const distance = Math.min(Math.abs(dx) - gap, room, w * 2.5);
  return distance < 30 ? 0 : Math.sign(dx) * Math.floor(distance);
}

// 任务栏可能在任意显示器，工作区使用桌面逻辑像素，副屏原点可能为负。
function seatY(bounds, area) {
  return Math.round(area.y + Math.max(0, area.height - bounds.height));
}

module.exports = { advanceWithinWorkArea, approachDistance, seatY };
