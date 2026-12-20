import { VISIBILITY } from '../config.js';
import { angleDiff, clamp, hasLineOfSight, segmentAabbTime, TAU } from '../core/math.js';

const PERIMETER_RAYS = 180;
const CORNER_EPSILON = 1e-5;
const { forwardRange, halfArc, peripheralRadius } = VISIBILITY;

export function cornerPeek(player, walls) {
  const { x, y } = player;
  const { peekCornerDistance: reach, peekOffset } = VISIBILITY;
  let best = null, nearest = reach, nearestFace = Infinity;
  const solid = (px, py) => walls.some(wall => px > wall.x && px < wall.x + wall.w &&
    py > wall.y && py < wall.y + wall.h);
  for (const wall of walls) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cx = sx < 0 ? wall.x : wall.x + wall.w;
      const cy = sy < 0 ? wall.y : wall.y + wall.h;
      const dx = cx - x, dy = cy - y;
      const distance = Math.hypot(dx, dy);
      if (distance > nearest) continue;

      // Only a convex corner of the combined walls is a lip; joined rectangles
      // otherwise create fake corners along straight walls or inside joints.
      const ex = sx * CORNER_EPSILON, ey = sy * CORNER_EPSILON;
      if (solid(cx + ex, cy - ey) || solid(cx - ex, cy + ey) || solid(cx + ex, cy + ey)) continue;

      // Lean outward along the visible face. Use the lip's outward direction
      // even after the player crosses it, so the view cannot reverse at the edge.
      // From a diagonal approach either face can work; prefer the closer lip.
      const consider = (px, py, face) => {
        if (distance === nearest && face >= nearestFace) return;
        if (!hasLineOfSight(x, y, x + px, y + py, walls)) return;
        best = { x: px, y: py };
        nearest = distance;
        nearestFace = face;
      };
      if (dy * sy < 0) consider(sx * peekOffset, 0, Math.abs(dx));
      if (dx * sx < 0) consider(0, sy * peekOffset, Math.abs(dy));
    }
  }
  return best;
}

export function drawPeekSightline(ctx, player, origin) {
  const distance = Math.hypot(origin.x - player.x, origin.y - player.y);
  if (distance < 1) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, distance / VISIBILITY.peekOffset);
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = '#bae6fd88';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(player.x, player.y);
  ctx.lineTo(origin.x, origin.y);
  ctx.stroke();
  ctx.restore();
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const withinCone = (origin, angle, point) =>
  distance(origin, point) <= forwardRange &&
  Math.abs(angleDiff(angle, Math.atan2(point.y - origin.y, point.x - origin.x))) <= halfArc + 1e-9;
const clear = (origin, point, walls) => hasLineOfSight(origin.x, origin.y, point.x, point.y, walls);

export function playerCanSee(player, point, walls, origin = player, angle = player.angle ?? 0) {
  return (distance(player, point) <= peripheralRadius && clear(player, point, walls)) ||
    (withinCone(origin, angle, point) && clear(origin, point, walls));
}

function cast({ x, y }, walls, range, start, arc) {
  const fullCircle = arc === TAU;
  const count = Math.ceil(PERIMETER_RAYS * arc / TAU);
  // Extend the baseline rays so their chords reach the full requested range.
  // Corner rays split those chords at the occluder edges.
  const rayLength = range / Math.cos(arc / count / 2) + 1e-3;
  const rayLengthSq = rayLength * rayLength;
  const nearby = walls.filter(wall => {
    const dx = x - clamp(x, wall.x, wall.x + wall.w);
    const dy = y - clamp(y, wall.y, wall.y + wall.h);
    return dx * dx + dy * dy <= rayLengthSq;
  });
  const angles = Array.from({ length: count + Number(!fullCircle) }, (_, i) => arc * i / count);
  function addCorners(left, top, right, bottom) {
    for (const cx of [left, right]) {
      for (const cy of [top, bottom]) {
        const corner = Math.atan2(cy - y, cx - x);
        for (const offset of [-CORNER_EPSILON, 0, CORNER_EPSILON]) {
          const angle = ((corner + offset - start) % TAU + TAU) % TAU;
          if (angle < arc) angles.push(angle);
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
  const polygon = fullCircle ? [] : [{ x, y }];
  for (let i = 0; i < angles.length; i++) {
    if (i > 0 && angles[i] === angles[i - 1]) continue;
    const angle = start + angles[i];
    const dx = rayLength * Math.cos(angle);
    const dy = rayLength * Math.sin(angle);
    let hit = 1;
    for (const wall of nearby) hit = Math.min(hit, segmentAabbTime(x, y, x + dx, y + dy, wall));
    polygon.push({ x: x + dx * hit, y: y + dy * hit });
  }
  return polygon;
}

// Shared by the player's peripheral sight and environmental light pools.
export const radialVisibility = (origin, walls, range) => cast(origin, walls, range, 0, TAU);

export function createVisibility(player, walls, origin = player) {
  const angle = player.angle ?? 0;
  return {
    forward: cast(origin, walls, forwardRange, angle - halfArc, 2 * halfArc),
    peripheral: radialVisibility(player, walls, peripheralRadius),
    // Clip lighting and sprites to the sight shape, but test sprite centers exactly.
    contains: point => playerCanSee(player, point, walls, origin, angle),
  };
}

export function visibilityPath(...polygons) {
  const path = new Path2D();
  for (const polygon of polygons) {
    path.moveTo(polygon[0].x, polygon[0].y);
    for (let i = 1; i < polygon.length; i++) path.lineTo(polygon[i].x, polygon[i].y);
    path.closePath();
  }
  return path;
}
