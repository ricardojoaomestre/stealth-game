export const TAU = Math.PI * 2;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export function angleDiff(from, to) {
  const delta = to - from;
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export const lerpAngle = (from, to, amount) => from + angleDiff(from, to) * amount;

export function circleAabb(x, y, radius, wall) {
  const frame = wall.collisionFrame;
  if (frame) {
    const dx = x - frame.x, dy = y - frame.y;
    const { cos, sin, box } = frame;
    const hit = circleAabb(dx * cos + dy * sin, dy * cos - dx * sin, radius, box);
    if (!hit) return null;
    const { nx, ny, depth } = hit;
    return { nx: nx * cos - ny * sin, ny: nx * sin + ny * cos, depth };
  }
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
  const dx = endX - x, dy = endY - y;
  const right = wall.x + wall.w, bottom = wall.y + wall.h;
  let enter = 0;
  let exit = 1;
  // Keep the slab test allocation-free: both sight masks cast many of these
  // segments each frame, and the same query runs in the fixed-step simulation.
  if (dx === 0) {
    if (x < wall.x || x > right) return Infinity;
  } else {
    const a = (wall.x - x) / dx, b = (right - x) / dx;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return Infinity;
  }
  if (dy === 0) {
    if (y < wall.y || y > bottom) return Infinity;
  } else {
    const a = (wall.y - y) / dy, b = (bottom - y) / dy;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  return enter > exit ? Infinity : enter;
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
  return walls.every(wall => {
    const frame = wall.collisionFrame;
    if (!frame) return clearCircleSegment(x, y, endX, endY, radius, wall);
    const { x: px, y: py, cos, sin, box } = frame;
    const dx = x - px, dy = y - py, ex = endX - px, ey = endY - py;
    return clearCircleSegment(dx * cos + dy * sin, dy * cos - dx * sin,
      ex * cos + ey * sin, ey * cos - ex * sin, radius, box);
  });
}

function clearCircleSegment(x, y, endX, endY, radius, { x: wx, y: wy, w, h }) {
  // A wall padded by a circle is two overlapping strips plus four round corners.
  // A tangent is safe, so leave a small tolerance for a player already sliding along a wall.
  const r = radius - 1e-6;
  return segmentAabbTime(x, y, endX, endY, { x: wx - r, y: wy, w: w + 2 * r, h }) === Infinity &&
    segmentAabbTime(x, y, endX, endY, { x: wx, y: wy - r, w, h: h + 2 * r }) === Infinity &&
    [wx, wx + w].every(cx => [wy, wy + h].every(cy =>
      segmentCircleTime(x, y, endX, endY, cx, cy, r) === Infinity));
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
