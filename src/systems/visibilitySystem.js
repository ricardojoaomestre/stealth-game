import { AIM, VISIBILITY } from '../config.js';
import { clamp, hasLineOfSight, segmentAabbTime, TAU } from '../core/math.js';

const PERIMETER_RAYS = 180;
const CORNER_EPSILON = 1e-5;
const { clearRadius, shadowRadius, peripheralRadius, shadowRgb, shadowOpacity } = VISIBILITY;
// Keep the chords between perimeter samples outside the circular lighting cutoff.
const rayLength = shadowRadius / Math.cos(Math.PI / PERIMETER_RAYS) + 1e-3;
const shadow = alpha => `rgba(${shadowRgb}, ${alpha})`;

export function cornerPeek(player, walls) {
  const { x, y, angle, speed } = player;
  if (speed >= AIM.stationarySpeed) return null;
  const { peekCornerDistance: reach, peekOffset } = VISIBILITY;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const nearCorner = walls.some(wall =>
    [wall.x, wall.x + wall.w].some(cx => [wall.y, wall.y + wall.h].some(cy =>
      Math.hypot(cx - x, cy - y) < reach && (cx - x) * dx + (cy - y) * dy >= -CORNER_EPSILON &&
      !walls.some(other => other !== wall && cx >= other.x && cx <= other.x + other.w &&
        cy >= other.y && cy <= other.y + other.h))));
  if (!nearCorner || !hasLineOfSight(x, y, x + dx * reach, y + dy * reach, walls)) return null;
  return { x: dx * peekOffset, y: dy * peekOffset };
}

export function createVisibility({ x, y }, walls) {
  const nearby = walls.filter(wall => {
    const dx = x - clamp(x, wall.x, wall.x + wall.w);
    const dy = y - clamp(y, wall.y, wall.y + wall.h);
    return dx * dx + dy * dy <= rayLength ** 2;
  });
  const angles = Array.from({ length: PERIMETER_RAYS }, (_, i) => TAU * i / PERIMETER_RAYS);
  function addCorners(left, top, right, bottom) {
    for (const cx of [left, right]) {
      for (const cy of [top, bottom]) {
        const corner = Math.atan2(cy - y, cx - x);
        for (const offset of [-CORNER_EPSILON, 0, CORNER_EPSILON]) {
          angles.push((corner + offset + TAU) % TAU);
        }
      }
    }
  }
  for (let i = 0; i < nearby.length; i++) {
    const wall = nearby[i];
    addCorners(wall.x, wall.y, wall.x + wall.w, wall.y + wall.h);
    // Overlapping rectangles can form a corner where two edges cross.
    for (let j = 0; j < i; j++) {
      const other = nearby[j];
      const left = Math.max(wall.x, other.x), right = Math.min(wall.x + wall.w, other.x + other.w);
      const top = Math.max(wall.y, other.y), bottom = Math.min(wall.y + wall.h, other.y + other.h);
      if (left < right && top < bottom) addCorners(left, top, right, bottom);
    }
  }
  angles.sort((a, b) => a - b);
  const polygon = angles.map(angle => {
    const dx = rayLength * Math.cos(angle);
    const dy = rayLength * Math.sin(angle);
    let hit = 1;
    for (const wall of nearby) hit = Math.min(hit, segmentAabbTime(x, y, x + dx, y + dy, wall));
    return { x: x + dx * hit, y: y + dy * hit };
  });

  return {
    polygon,
    // Test the center exactly as well as clipping the sprite to the polygon:
    // a sprite whose center is occluded must not peek out from around a corner.
    contains: point => (point.x - x) ** 2 + (point.y - y) ** 2 < shadowRadius ** 2 &&
      hasLineOfSight(x, y, point.x, point.y, nearby),
  };
}

export function visibilityPath(polygon) {
  const path = new Path2D();
  path.moveTo(polygon[0].x, polygon[0].y);
  for (let i = 1; i < polygon.length; i++) path.lineTo(polygon[i].x, polygon[i].y);
  path.closePath();
  return path;
}

// Draw with the same world transform as the game, including camera shake and device scaling.
export function drawDarkness(ctx, path, { x, y }, view, { width, height }) {
  const outside = new Path2D(path);
  outside.rect(view.x, view.y, width, height);
  ctx.fillStyle = shadow(shadowOpacity);
  ctx.fill(outside, 'evenodd');

  ctx.save();
  ctx.clip(path);
  const gradient = ctx.createRadialGradient(x, y, clearRadius, x, y, shadowRadius);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    gradient.addColorStop(t, shadow(shadowOpacity * t * t * (3 - 2 * t)));
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(view.x, view.y, width, height);
  ctx.restore();
}

// The near-field halo is omnidirectional but respects the same wall clip.
export function drawPeripheralHalo(ctx, { x, y }) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, peripheralRadius);
  halo.addColorStop(0, 'rgba(125, 211, 252, 0.12)');
  halo.addColorStop(1, 'rgba(125, 211, 252, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x - peripheralRadius, y - peripheralRadius, peripheralRadius * 2, peripheralRadius * 2);
}
