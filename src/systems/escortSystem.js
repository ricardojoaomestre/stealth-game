import { ESCORT, MOVEMENT } from '../config.js';
import { hasLineOfSight, isCirclePathClear, moveCircle } from '../core/math.js';
import { movementObstacles, solidObstacles } from './doorSystem.js';
import { missionEnded } from './missionSystem.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function hostageCandidate(world, accepts) {
  const { player } = world;
  if (player.lunge) return null;
  const walls = solidObstacles(world);
  let best = null, nearest = ESCORT.reach;
  for (const hostage of world.hostages ?? []) {
    if (hostage.freed || (accepts && !accepts(hostage))) continue;
    const gap = distance(player, hostage);
    if (gap > nearest || !hasLineOfSight(player.x, player.y, hostage.x, hostage.y, walls)) continue;
    best = hostage;
    nearest = gap;
  }
  return best;
}

export function freeHostage(world, hostage = hostageCandidate(world)) {
  if (!hostage || hostage.freed) return false;
  hostage.freed = true;
  hostage.following = true;
  return true;
}

function followPoint(player) {
  const heading = player.speed > 1 ? Math.atan2(player.vy, player.vx) : player.angle ?? 0;
  return {
    x: player.x - Math.cos(heading) * ESCORT.followDistance,
    y: player.y - Math.sin(heading) * ESCORT.followDistance,
  };
}

function stepHostage(world, hostage, dt) {
  const { player } = world;
  const walls = movementObstacles(world);
  const dest = followPoint(player);
  const clearDest = isCirclePathClear(hostage.x, hostage.y, dest.x, dest.y, hostage.radius, walls);
  const clearPlayer = isCirclePathClear(hostage.x, hostage.y, player.x, player.y, hostage.radius, walls);
  const goal = clearDest ? dest : clearPlayer ? player : null;
  if (!goal) {
    hostage.vx = hostage.vy = hostage.speed = 0;
    return;
  }
  const dx = goal.x - hostage.x, dy = goal.y - hostage.y;
  const gap = Math.hypot(dx, dy);
  if (gap <= 2) {
    hostage.vx = hostage.vy = hostage.speed = 0;
    return;
  }
  const speed = Math.min(MOVEMENT.defaultWalkSpeed, gap / Math.max(dt, 1e-6));
  hostage.vx = dx / gap * speed;
  hostage.vy = dy / gap * speed;
  hostage.angle = Math.atan2(hostage.vy, hostage.vx);
  moveCircle(hostage, walls, dt);
  hostage.speed = Math.hypot(hostage.vx, hostage.vy);
}

export function updateEscort(world, dt) {
  if (world.mission && missionEnded(world.mission)) return;
  for (const hostage of world.hostages ?? []) {
    if (!hostage.freed || !hostage.following) continue;
    stepHostage(world, hostage, dt);
  }
}

export function drawEscort(ctx, world, visible) {
  for (const hostage of world.hostages ?? []) {
    if (visible && !visible(hostage)) continue;
    ctx.beginPath();
    ctx.arc(hostage.x, hostage.y, hostage.radius, 0, Math.PI * 2);
    ctx.fillStyle = hostage.freed ? '#86efac' : '#fde68a';
    ctx.fill();
  }
}
