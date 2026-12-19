import { AIM, GUARD, SECURITY } from '../config.js';
import { clamp, damp, hasLineOfSight, lerpAngle, TAU } from '../core/math.js';
import { visionSample } from '../core/vision.js';
import { addSuspicion, isGuardActive, recordDetection, rememberPlayerPosition, setGuardTarget } from './guardAwareness.js';
import { guardRoute } from './guardNavigation.js';
import { canUseAlarm, findAlarmRun, guardVisionHalfArc, triggerFacilityAlarm } from './securitySystem.js';

export function visibleGuards(world, range = AIM.range) {
  const { player, guards, walls } = world;
  return guards
    .map(guard => ({ guard, distance: Math.hypot(guard.x - player.x, guard.y - player.y) }))
    .filter(({ guard, distance }) =>
      distance <= range && hasLineOfSight(player.x, player.y, guard.x, guard.y, walls))
    .sort((a, b) => a.distance - b.distance)
    .map(({ guard }) => guard);
}

export const canTakedown = guard => !guard.seesPlayer && !(guard.stun > 0) &&
  (guard.state === 'PATROL' || (guard.state === 'SUSPICIOUS' && guard.target?.kind === 'coin'));

// Velocity stays on each validated route segment, so damping can't cut through a corner.
function walkRoute(guard, route, speed, dt) {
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
      guard.angle = lerpAngle(guard.angle, Math.atan2(dy, dx), damp(GUARD.trackingTurn, step));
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

function patrolPoints(guard) {
  return guard.waypoints?.length ? guard.waypoints : [{ x: guard.postX, y: guard.postY }];
}

function arriveAtWaypoint(guard) {
  const waypoints = patrolPoints(guard);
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

function resumePatrol(guard, walls) {
  guard.state = 'PATROL';
  guard.target = guard.response = null;
  guard.pace = 0;
  guard.sweepTime = 0;
  const patrol = patrolFor(guard);
  const nearest = patrolPoints(guard).map((point, index) => ({ point, index, distance: Math.hypot(point.x - guard.x, point.y - guard.y) }))
    .sort((a, b) => a.distance - b.distance);
  for (const { point, index } of nearest) {
    const route = guardRoute(guard, point, walls);
    const end = route.at(-1);
    if (end?.x === point.x && end.y === point.y) {
      Object.assign(patrol, { index, wait: 0, route });
      return;
    }
  }
  Object.assign(patrol, { wait: Infinity, route: null, scanAngle: guard.angle });
}

function updatePatrol(guard, walls, dt) {
  const patrol = patrolFor(guard);
  if (patrol.wait > 0 || (!guard.waypoints?.length && !patrol.route)) {
    const sweep = Math.sin(guard.sweepTime * GUARD.sweepRate) * GUARD.sweepArc;
    patrol.wait = Math.max(0, patrol.wait - dt);
    guard.angle = lerpAngle(guard.angle, patrol.scanAngle + sweep, damp(GUARD.trackingTurn, dt));
  } else {
    patrol.route ??= guardRoute(guard, patrolPoints(guard)[patrol.index], walls);
    walkRoute(guard, patrol.route, GUARD.patrolSpeed, dt);
    if (!patrol.route.length) arriveAtWaypoint(guard);
  }
}

function discoverBody(guard, bodies, walls, halfArc) {
  const body = bodies.find(body => !guard.seenBodies?.has(body) &&
    visionSample(guard, body, walls, GUARD.bodyVisionRange, halfArc));
  if (!body) return;
  (guard.seenBodies ??= new Set()).add(body);
  addSuspicion(guard, body, 'body', GUARD.bodySuspicion);
}

function face(guard, point, dt) {
  if (guard.x !== point.x || guard.y !== point.y) {
    guard.angle = lerpAngle(guard.angle, Math.atan2(point.y - guard.y, point.x - guard.x), damp(GUARD.trackingTurn, dt));
  }
}

function updateResponse(guard, walls, dt) {
  const { target } = guard;
  const alert = guard.state === 'ALERT';
  if (guard.seesPlayer && Math.hypot(target.x - guard.x, target.y - guard.y) <= GUARD.pursuitStopDistance) {
    guard.response = null;
    guard.pace = 0;
    return;
  }
  let response = guard.response;
  const shift = response ? Math.hypot(target.x - response.goal.x, target.y - response.goal.y) : Infinity;
  if (!response || shift >= GUARD.retargetDistance || (!response.route.length && shift > 1e-6)) {
    guard.response = response = { goal: target, route: guardRoute(guard, target, walls), scanTime: 0, scanAngle: null };
  }
  const speed = GUARD.patrolSpeed * (alert ? GUARD.pursuitSpeedScale : GUARD.suspiciousSpeedScale);
  dt = walkRoute(guard, response.route, speed, dt);
  if (response.route.length || guard.seesPlayer || dt <= 0) return;

  response.scanAngle ??= guard.angle;
  response.scanTime += dt;
  const duration = alert ? GUARD.searchDuration : GUARD.investigateDuration;
  const arc = alert ? GUARD.alertSweepArc : GUARD.sweepArc;
  const bearing = response.scanAngle + Math.sin(TAU * response.scanTime / duration) * arc;
  guard.angle = lerpAngle(guard.angle, bearing, damp(GUARD.trackingTurn, dt));
  if (alert) {
    // Keep the full alert during the LKP sweep, then step down into a suspicious scan.
    const excess = response.scanTime - duration;
    if (excess >= -1e-9) {
      guard.state = 'SUSPICIOUS';
      guard.suspicion = Math.max(GUARD.suspiciousThreshold, 1 - Math.max(1e-9, GUARD.suspicionDecay * excess));
      guard.confirmedDetection = false;
      response.scanTime = 0;
      response.scanAngle = guard.angle;
    }
  } else {
    // A weak clue still gets a complete scan even if its meter reaches the threshold early.
    const floor = response.scanTime < duration - 1e-9 ? GUARD.suspiciousThreshold : 0;
    guard.suspicion = Math.max(floor, guard.suspicion - GUARD.suspicionDecay * dt);
    if (guard.suspicion < GUARD.suspiciousThreshold) resumePatrol(guard, walls);
  }
}

function updateAlarmRun(world, guard, dt) {
  if (!guard.alarmChecked) {
    guard.alarmRun = findAlarmRun(world, guard);
    guard.alarmChecked = true;
  }
  const run = guard.alarmRun;
  if (!run) return false;
  if (!canUseAlarm(world, run.panel)) {
    guard.alarmRun = null;
    return false;
  }
  const left = walkRoute(guard, run.route, GUARD.patrolSpeed * SECURITY.panel.runSpeedScale, dt);
  if (!run.route.length) {
    face(guard, run.panel, left);
    run.elapsed += left;
    if (run.elapsed >= SECURITY.panel.activationTime - 1e-9) triggerFacilityAlarm(world, guard);
  }
  return true;
}

export function updateGuards(world, dt) {
  const { player, guards, walls, bodies = [] } = world;
  for (const guard of guards) {
    guard.postX ??= guard.x;
    guard.postY ??= guard.y;
    guard.seesPlayer = false;
    if (!isGuardActive(guard, player)) {
      guard.alarmRun = null;
      guard.pace = 0;
      guard.stun = Math.max(0, guard.stun - dt);
      continue;
    }

    guard.sweepTime += dt;
    const halfArc = guardVisionHalfArc(world, guard);
    const range = guard.visionRange ?? GUARD.visionRange;
    const vision = visionSample(guard, player, walls, range, halfArc);
    guard.seesPlayer = !!vision;
    if (vision) {
      const depth = clamp((vision.distance - GUARD.closeVisionRange) / Math.max(1, range - GUARD.closeVisionRange), 0, 1);
      const difficulty = Math.max(depth, vision.offset / halfArc);
      const exposureTime = GUARD.closeDetectionTime + (GUARD.edgeDetectionTime - GUARD.closeDetectionTime) * difficulty;
      if (guard.state !== 'ALERT') addSuspicion(guard, player, 'player', dt / exposureTime);
      if (guard.state === 'ALERT') {
        setGuardTarget(guard, player, 'player');
        rememberPlayerPosition(world, player);
        recordDetection(world, guard);
      }
    } else if (guard.state === 'PATROL') {
      discoverBody(guard, bodies, walls, halfArc);
    }

    if (guard.state === 'ALERT' && updateAlarmRun(world, guard, dt)) continue;
    if (guard.state === 'PATROL') {
      if (!vision) {
        guard.suspicion = Math.max(0, guard.suspicion - dt * GUARD.suspicionDecay);
        updatePatrol(guard, walls, dt);
      }
    } else {
      updateResponse(guard, walls, dt);
    }
    if (vision) face(guard, player, dt);
  }
}
