import { VISIBILITY } from '../config.js';
import { clamp, hasLineOfSight, segmentAabbTime, TAU } from '../core/math.js';

const PERIMETER_RAYS = 180;
const CORNER_EPSILON = 1e-5;
const { clearRadius, fogRadius } = VISIBILITY;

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

const clear = (origin, point, walls) => hasLineOfSight(origin.x, origin.y, point.x, point.y, walls);
const hasPeek = (player, origin, walls) =>
  (player.x !== origin.x || player.y !== origin.y) && clear(player, origin, walls);

function inSight(player, point, walls, peek) {
  return (point.x - player.x) ** 2 + (point.y - player.y) ** 2 <= fogRadius ** 2 &&
    (clear(player, point, walls) || (peek != null && clear(peek, point, walls)));
}

export function playerCanSee(player, point, walls, origin = player) {
  return inSight(player, point, walls, hasPeek(player, origin, walls) ? origin : null);
}

// Shared by the player's sight and environmental light pools.
// `walls` includes each door's endpoint footprint from solidObstacles().
export function radialVisibility({ x, y }, walls, range, center = { x, y }) {
  const step = TAU / PERIMETER_RAYS;
  // Extend the baseline rays so their chords reach the full requested range.
  // Corner rays split those chords at the occluder edges.
  const radius = range / Math.cos(step / 2) + 1e-3;
  const nearby = walls.filter(wall => {
    const dx = center.x - clamp(center.x, wall.x, wall.x + wall.w);
    const dy = center.y - clamp(center.y, wall.y, wall.y + wall.h);
    return dx * dx + dy * dy <= radius * radius;
  });
  const angles = Array.from({ length: PERIMETER_RAYS }, (_, i) => step * i);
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
  const polygon = [];
  const cx = center.x - x, cy = center.y - y;
  const circle = radius * radius - cx * cx - cy * cy;
  for (let i = 0; i < angles.length; i++) {
    if (i > 0 && angles[i] === angles[i - 1]) continue;
    const ux = Math.cos(angles[i]), uy = Math.sin(angles[i]);
    // A lean changes where the rays start, not the player-centered range.
    const dot = ux * cx + uy * cy;
    const length = cx || cy ? dot + Math.sqrt(dot * dot + circle) : radius;
    const dx = length * ux, dy = length * uy;
    let hit = 1;
    for (const wall of nearby) hit = Math.min(hit, segmentAabbTime(x, y, x + dx, y + dy, wall));
    polygon.push({ x: x + dx * hit, y: y + dy * hit });
  }
  return polygon;
}

export function createVisibility(player, walls, origin = player) {
  const center = { x: player.x, y: player.y };
  const peek = hasPeek(center, origin, walls) ? origin : null;
  return {
    radial: radialVisibility(center, walls, fogRadius),
    peek: peek ? radialVisibility(peek, walls, fogRadius, center) : [],
    // Clip floor lighting to the polygon, but test entity centers exactly.
    contains: point => inSight(center, point, walls, peek),
  };
}

// Approximate smoothstep with stops so both renderers share the same soft rim.
export function sightGradient(ctx, { x, y }, color) {
  const gradient = ctx.createRadialGradient(x, y, clearRadius, x, y, fogRadius);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    gradient.addColorStop(t, color(t * t * (3 - 2 * t)));
  }
  return gradient;
}

export function visibilityPath(...polygons) {
  const path = new Path2D();
  for (const polygon of polygons) {
    if (!polygon.length) continue;
    path.moveTo(polygon[0].x, polygon[0].y);
    for (let i = 1; i < polygon.length; i++) path.lineTo(polygon[i].x, polygon[i].y);
    path.closePath();
  }
  return path;
}
