export const TAU = Math.PI * 2;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export function angleDiff(from, to) {
  const delta = to - from;
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export const lerpAngle = (from, to, amount) => from + angleDiff(from, to) * amount;

export function circleAabb(x, y, radius, wall) {
  const dx = x - clamp(x, wall.x, wall.x + wall.w);
  const dy = y - clamp(y, wall.y, wall.y + wall.h);
  const distance = Math.hypot(dx, dy);
  if (distance >= radius) return null;
  if (distance > 0) return { nx: dx / distance, ny: dy / distance, depth: radius - distance };

  // The center is inside the wall. Push out through its nearest face.
  const sides = [
    { nx: -1, ny: 0, depth: x - wall.x },
    { nx: 1, ny: 0, depth: wall.x + wall.w - x },
    { nx: 0, ny: -1, depth: y - wall.y },
    { nx: 0, ny: 1, depth: wall.y + wall.h - y },
  ];
  const nearest = sides.reduce((a, b) => a.depth <= b.depth ? a : b);
  return { ...nearest, depth: nearest.depth + radius };
}

// First intersection on [0, 1], or Infinity if the segment misses.
export function segmentAabbTime(x, y, endX, endY, wall) {
  let enter = 0;
  let exit = 1;
  for (const [origin, delta, min, max] of [
    [x, endX - x, wall.x, wall.x + wall.w],
    [y, endY - y, wall.y, wall.y + wall.h],
  ]) {
    if (delta === 0) {
      if (origin < min || origin > max) return Infinity;
      continue;
    }
    const a = (min - origin) / delta;
    const b = (max - origin) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return Infinity;
  }
  return enter;
}

export function segmentCircleTime(x, y, endX, endY, cx, cy, radius) {
  const dx = endX - x;
  const dy = endY - y;
  const ox = x - cx;
  const oy = y - cy;
  const c = ox * ox + oy * oy - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a === 0) return Infinity;
  const b = ox * dx + oy * dy;
  const discriminant = b * b - a * c;
  if (discriminant < 0) return Infinity;
  const t = (-b - Math.sqrt(discriminant)) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}

export function hasLineOfSight(x, y, endX, endY, walls) {
  return !walls.some(wall => segmentAabbTime(x, y, endX, endY, wall) !== Infinity);
}

export function isCirclePathClear(x, y, endX, endY, radius, walls) {
  // A wall padded by a circle is two overlapping strips plus four round corners.
  // A tangent is safe, so leave a small tolerance for a player already sliding along a wall.
  const r = radius - 1e-6;
  return walls.every(({ x: wx, y: wy, w, h }) =>
    segmentAabbTime(x, y, endX, endY, { x: wx - r, y: wy, w: w + 2 * r, h }) === Infinity &&
    segmentAabbTime(x, y, endX, endY, { x: wx, y: wy - r, w, h: h + 2 * r }) === Infinity &&
    [wx, wx + w].every(cx => [wy, wy + h].every(cy =>
      segmentCircleTime(x, y, endX, endY, cx, cy, r) === Infinity)));
}

export function moveCircle(body, walls, dt) {
  const { x, y, radius } = body;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  for (let pass = 0; pass < 3; pass++) {
    let collided = false;
    for (const wall of walls) {
      const hit = circleAabb(body.x, body.y, body.radius, wall);
      if (!hit) continue;
      collided = true;
      body.x += hit.nx * hit.depth;
      body.y += hit.ny * hit.depth;
      const inward = Math.min(0, body.vx * hit.nx + body.vy * hit.ny);
      body.vx -= hit.nx * inward;
      body.vy -= hit.ny * inward;
    }
    if (!collided) return;
  }
  // Opposing corners in a too-narrow gap can undo each other's correction.
  // Don't carry that penetration into the next step from an initially clear position.
  const overlaps = (px, py) => walls.some(wall => circleAabb(px, py, radius - 1e-6, wall));
  if (overlaps(body.x, body.y) && !overlaps(x, y)) {
    body.x = x;
    body.y = y;
    body.vx = body.vy = 0;
  }
}
