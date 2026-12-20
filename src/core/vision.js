import { angleDiff, hasLineOfSight, segmentAabbTime } from './math.js';

// Returns distance and angular offset only for unoccluded targets in the cone.
export function visionSample({ x, y, angle }, target, walls, range, halfArc) {
  const dx = target.x - x;
  const dy = target.y - y;
  const distance = Math.hypot(dx, dy);
  const offset = distance ? Math.abs(angleDiff(angle, Math.atan2(dy, dx))) : 0;
  if (distance > range || offset > halfArc || !hasLineOfSight(x, y, target.x, target.y, walls)) return null;
  return { distance, offset };
}

export function drawVisionCone(ctx, { x, y, angle }, walls, range, halfArc, color, outline) {
  const rays = Array.from({ length: 17 }, (_, i) => -halfArc + i * halfArc / 8);
  const epsilon = 1e-4;
  for (const wall of walls) {
    for (const cx of [wall.x, wall.x + wall.w]) {
      for (const cy of [wall.y, wall.y + wall.h]) {
        const offset = angleDiff(angle, Math.atan2(cy - y, cx - x));
        if (Math.abs(offset) + epsilon < halfArc) rays.push(offset - epsilon, offset + epsilon);
      }
    }
  }
  rays.sort((a, b) => a - b);
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (const offset of rays) {
    const dx = Math.cos(angle + offset) * range;
    const dy = Math.sin(angle + offset) * range;
    let t = 1;
    for (const wall of walls) t = Math.min(t, segmentAabbTime(x, y, x + dx, y + dy, wall));
    ctx.lineTo(x + dx * t, y + dy * t);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (outline) {
    ctx.save();
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
}
