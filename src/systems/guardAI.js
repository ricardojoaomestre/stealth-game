import { AIM, GUARD } from '../config.js';
import { angleDiff, damp, hasLineOfSight, lerpAngle } from '../core/math.js';
import { guardRoute } from './guardNavigation.js';

export function visibleGuards(world, range = AIM.range) {
  const { player, guards, walls } = world;
  return guards
    .map(guard => ({ guard, distance: Math.hypot(guard.x - player.x, guard.y - player.y) }))
    .filter(({ guard, distance }) =>
      distance <= range && hasLineOfSight(player.x, player.y, guard.x, guard.y, walls))
    .sort((a, b) => a.distance - b.distance)
    .map(({ guard }) => guard);
}

export function markSpotted(guard, player) {
  guard.state = 'SPOTTED';
  guard.alert = 1;
  guard.distraction = null;
  guard.targetX = player.x;
  guard.targetY = player.y;
}

export const isUnalerted = guard => guard.state === 'PATROL' && guard.alert === 0 && guard.stun === 0;
export const canTakedown = guard => isUnalerted(guard) ||
  (guard.state === 'INVESTIGATE' && !!guard.distraction && guard.alert === 0 && guard.stun === 0);

export function investigateDistraction(guard, x, y, walls) {
  guard.state = 'INVESTIGATE';
  guard.targetX = x;
  guard.targetY = y;
  guard.distraction = { phase: 'walk', route: guardRoute(guard, { x, y }, walls) };
}

function finishInvestigation(guard, walls) {
  const { postX = guard.x, postY = guard.y } = guard;
  if (guard.x !== postX || guard.y !== postY) {
    const route = guardRoute(guard, { x: postX, y: postY }, walls);
    if (route.length) {
      guard.distraction = { phase: 'return', route };
      return;
    }
  }
  guard.state = 'PATROL';
  guard.distraction = null;
}

function updateDistraction(guard, walls, dt) {
  const distraction = guard.distraction;
  if (distraction.phase !== 'scan') {
    const { route } = distraction;
    while (route.length && dt > 0) {
      const { x, y } = route[0];
      const dx = x - guard.x;
      const dy = y - guard.y;
      const distance = Math.hypot(dx, dy);
      const travelTime = distance / GUARD.investigateSpeed;
      const step = Math.min(dt, travelTime);
      if (distance > 0) {
        guard.angle = lerpAngle(guard.angle, Math.atan2(dy, dx), damp(GUARD.investigateTurn, step));
      }
      if (step < travelTime) {
        guard.x += dx * step / travelTime;
        guard.y += dy * step / travelTime;
        return;
      }
      Object.assign(guard, { x, y });
      route.shift();
      dt -= step;
    }
    if (route.length) return;
    if (distraction.phase === 'return') {
      guard.state = 'PATROL';
      guard.distraction = null;
      return;
    }
    distraction.phase = 'scan';
    distraction.scanAngle = guard.angle;
    guard.investigate = GUARD.investigateDuration;
  }
  guard.investigate = Math.max(0, guard.investigate - dt);
  const elapsed = GUARD.investigateDuration - guard.investigate;
  const sweep = distraction.scanAngle + Math.sin(elapsed / GUARD.investigateDuration * Math.PI * 2) * GUARD.sweepArc;
  guard.angle = lerpAngle(guard.angle, sweep, damp(GUARD.trackingTurn, dt));
  if (guard.investigate <= 1e-9) finishInvestigation(guard, walls);
}

export function updateGuards(world, dt) {
  const { player, guards, walls } = world;
  for (const guard of guards) {
    if (player.lunge?.guard === guard) continue;
    if (guard.stun > 0) {
      guard.stun = Math.max(0, guard.stun - dt);
      continue;
    }

    guard.sweepTime += dt;
    if (guard.distraction) {
      updateDistraction(guard, walls, dt);
    } else if (guard.state === 'PATROL') {
      const sweep = guard.baseAngle + Math.sin(guard.sweepTime * GUARD.sweepRate) * GUARD.sweepArc;
      guard.angle = lerpAngle(guard.angle, sweep, damp(GUARD.trackingTurn, dt));
    } else {
      const facing = Math.atan2(guard.targetY - guard.y, guard.targetX - guard.x);
      guard.angle = lerpAngle(guard.angle, facing, damp(GUARD.investigateTurn, dt));
    }

    const dx = player.x - guard.x;
    const dy = player.y - guard.y;
    const bearing = Math.atan2(dy, dx);
    const seesPlayer = Math.hypot(dx, dy) <= GUARD.visionRange &&
      Math.abs(angleDiff(guard.angle, bearing)) <= GUARD.visionHalfArc &&
      hasLineOfSight(guard.x, guard.y, player.x, player.y, walls);

    if (seesPlayer) {
      guard.alert = Math.min(1, guard.alert + dt * GUARD.suspicionRate);
      if (!guard.distraction) {
        guard.targetX = player.x;
        guard.targetY = player.y;
      }
      guard.angle = lerpAngle(guard.angle, bearing, damp(GUARD.trackingTurn, dt));
      if (guard.alert === 1) markSpotted(guard, player);
    } else if (guard.distraction || guard.state === 'PATROL') {
      guard.alert = Math.max(0, guard.alert - dt * GUARD.suspicionDecay);
    } else if (guard.state === 'INVESTIGATE') {
      guard.investigate -= dt;
      if (guard.investigate <= 0) {
        guard.alert = 0;
        finishInvestigation(guard, walls);
      }
    }
  }
}
