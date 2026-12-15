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

export function markSpotted(guard, { player, mission }) {
  if (guard.state !== 'SPOTTED' && mission) mission.metrics.detections++;
  guard.state = 'SPOTTED';
  guard.alert = 1;
  guard.distraction = null;
  guard.pace = 0;
  guard.targetX = player.x;
  guard.targetY = player.y;
}

export const isUnalerted = guard => guard.state === 'PATROL' && guard.alert === 0 && guard.stun === 0;
export const canTakedown = guard => isUnalerted(guard) ||
  (guard.state === 'INVESTIGATE' && !!guard.distraction && guard.alert === 0 && guard.stun === 0);

export function investigateDistraction(guard, x, y, walls) {
  guard.state = 'INVESTIGATE';
  guard.pace = 0;
  guard.targetX = x;
  guard.targetY = y;
  guard.distraction = { phase: 'walk', route: guardRoute(guard, { x, y }, walls) };
}

// Velocity stays on each validated route segment, so damping can't cut through a corner.
function walkRoute(guard, route, speed, dt, glance = 0) {
  while (route.length && dt > 0) {
    const point = route[0];
    const dx = point.x - guard.x;
    const dy = point.y - guard.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 1e-6) {
      const desired = speed * Math.min(1, 0.25 + 0.75 * distance / GUARD.brakingDistance);
      guard.pace ??= 0;
      guard.pace += (desired - guard.pace) * damp(GUARD.paceDamping, dt);
      const travelTime = distance / guard.pace;
      const step = Math.min(dt, travelTime);
      guard.angle = lerpAngle(guard.angle, Math.atan2(dy, dx) + glance, damp(GUARD.trackingTurn, step));
      if (step < travelTime) {
        guard.x += dx * step / travelTime;
        guard.y += dy * step / travelTime;
        return 0;
      }
      dt -= step;
    }
    guard.x = point.x;
    guard.y = point.y;
    guard.pace = 0;
    route.shift();
  }
  return dt;
}

function patrolFor(guard) {
  return guard.patrol ??= { index: 0, route: null, wait: 0, scanAngle: guard.baseAngle };
}

function arriveAtWaypoint(guard) {
  const { waypoints } = guard;
  if (!waypoints?.length) return;
  const patrol = patrolFor(guard);
  const point = waypoints[patrol.index];
  const next = waypoints[(patrol.index + 1) % waypoints.length];
  patrol.scanAngle = next === point
    ? guard.baseAngle
    : lerpAngle(guard.angle, Math.atan2(next.y - point.y, next.x - point.x), 0.5);
  patrol.wait = waypoints.length === 1 ? Infinity : point.wait ?? 0;
  patrol.index = (patrol.index + 1) % waypoints.length;
  patrol.route = null;
  guard.sweepTime = 0;
}

function finishInvestigation(guard, walls) {
  const points = guard.waypoints?.length
    ? guard.waypoints
    : [{ x: guard.postX ?? guard.x, y: guard.postY ?? guard.y }];
  const nearest = points.map((point, index) => ({ point, index, distance: Math.hypot(point.x - guard.x, point.y - guard.y) }))
    .sort((a, b) => a.distance - b.distance);
  for (const { point, index } of nearest) {
    const route = guardRoute(guard, point, walls);
    const end = route.at(-1);
    if (end?.x === point.x && end.y === point.y) {
      Object.assign(patrolFor(guard), { index, wait: 0, route: null });
      guard.pace = 0;
      guard.distraction = { phase: 'return', route };
      return;
    }
  }
  resumePatrol(guard);
}

function resumePatrol(guard) {
  guard.state = 'PATROL';
  guard.distraction = null;
  arriveAtWaypoint(guard);
}

function updateDistraction(guard, walls, dt) {
  const distraction = guard.distraction;
  if (distraction.phase !== 'scan') {
    dt = walkRoute(guard, distraction.route, GUARD.investigateSpeed, dt);
    if (distraction.route.length) return;
    if (distraction.phase === 'return') {
      resumePatrol(guard);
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

function updatePatrol(guard, walls, dt) {
  const patrol = patrolFor(guard);
  const alerted = guard.state === 'ALERT';
  const rate = alerted ? GUARD.alertSweepRate : GUARD.sweepRate;
  const arc = alerted ? GUARD.alertSweepArc : GUARD.sweepArc;
  const sweep = Math.sin(guard.sweepTime * rate) * arc;
  if (guard.bodyScan > 0) {
    guard.bodyScan = Math.max(0, guard.bodyScan - dt);
    guard.angle = lerpAngle(guard.angle, guard.bodyBearing + sweep, damp(GUARD.trackingTurn, dt));
  } else if (patrol.wait > 0 || !guard.waypoints?.length) {
    patrol.wait = Math.max(0, patrol.wait - dt);
    guard.angle = lerpAngle(guard.angle, patrol.scanAngle + sweep, damp(GUARD.trackingTurn, dt));
  } else {
    patrol.route ??= guardRoute(guard, guard.waypoints[patrol.index], walls);
    walkRoute(guard, patrol.route, GUARD.patrolSpeed, dt, alerted ? sweep * 0.55 : 0);
    if (!patrol.route.length) arriveAtWaypoint(guard);
  }
}

function inVision(guard, target, walls, range) {
  const dx = target.x - guard.x;
  const dy = target.y - guard.y;
  return Math.hypot(dx, dy) <= range &&
    Math.abs(angleDiff(guard.angle, Math.atan2(dy, dx))) <= GUARD.visionHalfArc &&
    hasLineOfSight(guard.x, guard.y, target.x, target.y, walls);
}

function discoverBody(guard, bodies, walls) {
  const body = bodies.find(body => !guard.seenBodies?.has(body) && inVision(guard, body, walls, GUARD.bodyVisionRange));
  if (!body) return;
  (guard.seenBodies ??= new Set()).add(body);
  guard.state = 'ALERT';
  guard.bodyScan = GUARD.alertScanDuration;
  guard.bodyBearing = Math.atan2(body.y - guard.y, body.x - guard.x);
  guard.pace = 0;
  guard.sweepTime = 0;
}

export function updateGuards(world, dt) {
  const { player, guards, walls, bodies = [] } = world;
  for (const guard of guards) {
    guard.seesPlayer = false;
    if (player.lunge?.guard === guard) continue;
    if (guard.stun > 0) {
      guard.stun = Math.max(0, guard.stun - dt);
      continue;
    }

    guard.sweepTime += dt;
    const patrolling = guard.state === 'PATROL' || guard.state === 'ALERT';
    if (patrolling) discoverBody(guard, bodies, walls);
    if (guard.distraction) {
      updateDistraction(guard, walls, dt);
    } else if (patrolling) {
      updatePatrol(guard, walls, dt);
    } else {
      const facing = Math.atan2(guard.targetY - guard.y, guard.targetX - guard.x);
      guard.angle = lerpAngle(guard.angle, facing, damp(GUARD.investigateTurn, dt));
    }

    guard.seesPlayer = inVision(guard, player, walls, GUARD.visionRange);
    if (guard.seesPlayer) {
      const bearing = Math.atan2(player.y - guard.y, player.x - guard.x);
      guard.alert = Math.min(1, guard.alert + dt * GUARD.suspicionRate);
      if (!guard.distraction) {
        guard.targetX = player.x;
        guard.targetY = player.y;
      }
      guard.angle = lerpAngle(guard.angle, bearing, damp(GUARD.trackingTurn, dt));
      if (guard.alert === 1) markSpotted(guard, world);
    } else if (guard.distraction || patrolling) {
      guard.alert = Math.max(0, guard.alert - dt * GUARD.suspicionDecay);
    } else if (guard.state === 'INVESTIGATE') {
      guard.investigate -= dt;
      if (guard.investigate <= 1e-9) {
        guard.alert = 0;
        finishInvestigation(guard, walls);
      }
    }
  }
}
