import { DISTRACTION, SOUND } from '../config.js';
import { screenToWorld } from '../core/camera.js';
import { segmentCircleTime } from '../core/math.js';
import { emitSound } from './acoustics.js';
import { solidObstacles } from './doorSystem.js';

const EPSILON = 1e-6;
const MAX_BOUNCES = 16;

function launch(player, aim, view) {
  const { x, y } = player;
  const { radius, facingDistance, maxDistance, flightTime } = DISTRACTION;
  let dx, dy;
  if (aim.kind === 'pointer') {
    const point = screenToWorld(aim, view);
    dx = point.x - x;
    dy = point.y - y;
    const scale = maxDistance / Math.max(maxDistance, Math.hypot(dx, dy));
    dx *= scale;
    dy *= scale;
  } else {
    const angle = aim.kind === 'angle' ? aim.angle : player.angle;
    dx = Math.cos(angle) * facingDistance;
    dy = Math.sin(angle) * facingDistance;
  }
  return { x, y, radius, vx: dx / flightTime, vy: dy / flightTime, remaining: flightTime };
}

function wallHit(coin, dx, dy, wall) {
  const { x, y, radius } = coin;
  const { x: left, y: top, w, h } = wall;
  const right = left + w;
  const bottom = top + h;
  let hit = null;
  function consider(t, nx, ny) {
    if (t >= 0 && t <= 1 && (!hit || t < hit.t) && dx * nx + dy * ny < 0) hit = { t, nx, ny };
  }

  // Sweep against the four offset faces, then the rounded corners of the padded wall.
  if (dx) {
    const nx = -Math.sign(dx);
    const t = ((dx > 0 ? left : right) + nx * radius - x) / dx;
    const contactY = y + dy * t;
    if (contactY >= top && contactY <= bottom) consider(t, nx, 0);
  }
  if (dy) {
    const ny = -Math.sign(dy);
    const t = ((dy > 0 ? top : bottom) + ny * radius - y) / dy;
    const contactX = x + dx * t;
    if (contactX >= left && contactX <= right) consider(t, 0, ny);
  }
  for (const [cx, sx] of [[left, -1], [right, 1]]) {
    for (const [cy, sy] of [[top, -1], [bottom, 1]]) {
      const t = segmentCircleTime(x, y, x + dx, y + dy, cx, cy, radius);
      if (t === Infinity) continue;
      const rx = x + dx * t - cx;
      const ry = y + dy * t - cy;
      if (rx * sx >= 0 && ry * sy >= 0) consider(t, rx / radius, ry / radius);
    }
  }
  return hit;
}

// Live coins and the preview use the same sweep, including time left after each bounce.
function advance(coin, walls, dt, points) {
  for (let bounces = 0; dt > 0 && bounces < MAX_BOUNCES; bounces++) {
    const dx = coin.vx * dt;
    const dy = coin.vy * dt;
    let hit = null;
    for (const wall of walls) {
      const candidate = wallHit(coin, dx, dy, wall);
      if (candidate && (!hit || candidate.t < hit.t)) hit = candidate;
    }
    if (!hit) {
      coin.x += dx;
      coin.y += dy;
      break;
    }
    const { t, nx, ny } = hit;
    coin.x += dx * t + nx * EPSILON;
    coin.y += dy * t + ny * EPSILON;
    points?.push({ x: coin.x, y: coin.y });
    const impulse = (1 + DISTRACTION.restitution) * (coin.vx * nx + coin.vy * ny);
    coin.vx -= impulse * nx;
    coin.vy -= impulse * ny;
    dt *= 1 - t;
  }
}

export function throwCoin(world, aim, view) {
  const { player } = world;
  if (player.coins <= 0 || player.lunge) return false;
  world.coins.push(launch(player, aim, view));
  player.coins--;
  world.audio?.playCoinToss();
  return true;
}

export function updateDistractions(world, dt, playClink) {
  const { coins } = world;
  const walls = solidObstacles(world);
  for (let i = 0; i < coins.length;) {
    const coin = coins[i];
    const time = Math.min(dt, coin.remaining);
    advance(coin, walls, time);
    coin.remaining -= time;
    if (coin.remaining > 1e-9) {
      i++;
      continue;
    }
    coins.splice(i, 1);
    emitSound(world, coin.x, coin.y, SOUND.coin, 'coin');
    world.audio?.playCoinLand();
    playClink?.();
  }
}

export function coinTrajectory(world, aim, view) {
  if (aim.kind === 'auto' || world.player.coins <= 0 || world.player.lunge) return [];
  const coin = launch(world.player, aim, view);
  const points = [{ x: coin.x, y: coin.y }];
  advance(coin, solidObstacles(world), coin.remaining, points);
  points.push({ x: coin.x, y: coin.y });
  return points;
}

export function drawDistractions(ctx, world, aim, view, isVisible) {
  const points = aim ? coinTrajectory(world, aim, view) : [];
  ctx.save();
  if (points.length) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
    ctx.strokeStyle = '#fde68a66';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 6]);
    ctx.stroke();
  }
  for (const coin of world.coins) {
    if (!isVisible(coin)) continue;
    const { x, y, radius, remaining } = coin;
    const arc = Math.sin(Math.PI * (1 - remaining / DISTRACTION.flightTime));
    const lift = y - 6 * arc;
    const size = radius * (1 + 0.4 * arc);
    ctx.beginPath();
    ctx.moveTo(x, lift - size);
    ctx.lineTo(x + size * 0.8, lift);
    ctx.lineTo(x, lift + size);
    ctx.lineTo(x - size * 0.8, lift);
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(x - 1, lift - size * 0.55, 2, 2);
  }
  ctx.restore();
}
