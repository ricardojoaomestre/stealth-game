import { AIM, CQC, GUARD, GUARD_FOOTSTEP, SECURITY, SOUND } from '../config.js';
import { angleDiff, clamp, damp, hasLineOfSight, lerpAngle, segmentAabbTime, TAU } from '../core/math.js';
import { visionSample } from '../core/vision.js';
import { emitSound, isFootstepLoud } from './acoustics.js';
import { clearGuardDoorway, guardObstacles, solidObstacles } from './doorSystem.js';
import {
  addSuspicion, isGuardActive, recordDetection, rememberPlayerPosition, setGuardTarget,
} from './guardAwareness.js';
import { guardRoute } from './guardNavigation.js';
import { startLkpSearch, trackPlayerSight } from './juiceSystem.js';
import {
  guardDetectionRange, guardSuspicionScale, restoreLightSwitch, shareActiveLightPool, updateConcealment,
} from './lightingSystem.js';
import {
  canUseAlarm, facilityAlarmActive, findAlarmRun, guardVisionHalfArc, refreshAlarmTimer, triggerFacilityAlarm,
} from './securitySystem.js';
import { playerCanSee } from './visibilitySystem.js';

export function visibleGuards(world, range = AIM.range) {
  const { player, guards } = world;
  const walls = solidObstacles(world);
  return guards
    .map(guard => ({ guard, distance: Math.hypot(guard.x - player.x, guard.y - player.y) }))
    .filter(({ guard, distance }) =>
      distance <= range && playerCanSee(player, guard, walls))
    .sort((a, b) => a.distance - b.distance)
    .map(({ guard }) => guard);
}

const distracted = guard => guard.state === 'SUSPICIOUS' && guard.target?.kind === 'coin';
export const canTakedown = guard => guard.takedownAllowed !== false && !guard.seesPlayer && !(guard.stun > 0) &&
  !(guard.koTimer > 0) && (guard.state === 'PATROL' || distracted(guard));

function peripheralSight(world, guard, player, walls, distance) {
  if (distance > GUARD.litPeripheralRange) return false;
  const bearing = Math.atan2(player.y - guard.y, player.x - guard.x);
  const rear = Math.abs(angleDiff(guard.angle + Math.PI, bearing)) <= CQC.halfArc;
  if (rear) {
    // Patrollers can't see directly behind themselves on a silent approach.
    // Investigating guards check nearby more closely, but leave the CQC pocket.
    if (distance <= CQC.reach) {
      if (!isFootstepLoud(player)) return false;
    } else if (guard.state === 'PATROL' || distracted(guard) || distance > GUARD.alertProximityRange) {
      return false;
    }
  }
  if (distance > GUARD.peripheralRange && (player.isInShadow ||
      !shareActiveLightPool(world.lights, player, guard, walls))) return false;
  return hasLineOfSight(guard.x, guard.y, player.x, player.y, walls);
}

// Velocity stays on each validated route segment, so damping can't cut through a corner.
function walkRoute(world, guard, route, speed, dt) {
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
      const ratio = step / travelTime;
      const doorway = clearGuardDoorway(world, guard, guard.x + dx * ratio, guard.y + dy * ratio, point);
      if (doorway !== 'clear') {
        guard.pace = 0;
        return doorway === 'waiting' ? 0 : -1;
      }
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
  patrol.wait = waypoints.length === 1 ? Infinity :
    clamp(GUARD.cornerWaitMin + (point.wait ?? 0), GUARD.cornerWaitMin, GUARD.cornerWaitMax);
  patrol.index = (patrol.index + 1) % waypoints.length;
  patrol.route = null;
  guard.sweepTime = 0;
}

function resumePatrol(guard, walls) {
  guard.state = 'PATROL';
  guard.target = guard.response = null;
  guard.bodyLead = false;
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

function updatePatrol(world, guard, walls, dt) {
  const patrol = patrolFor(guard);
  if (patrol.wait > 0 || (!guard.waypoints?.length && !patrol.route)) {
    const sweep = Math.sin(guard.sweepTime * GUARD.sweepRate) * (guard.sweepArc ?? GUARD.sweepArc);
    patrol.wait = Math.max(0, patrol.wait - dt);
    guard.angle = lerpAngle(guard.angle, patrol.scanAngle + sweep, damp(GUARD.trackingTurn, dt));
  } else {
    patrol.route ??= guardRoute(guard, patrolPoints(guard)[patrol.index], walls);
    if (walkRoute(world, guard, patrol.route, GUARD.patrolSpeed, dt) < 0) {
      patrol.route = null;
      return;
    }
    if (!patrol.route.length) arriveAtWaypoint(guard);
  }
}

function discoverBody(world, guard, bodies, walls, halfArc) {
  const body = bodies.find(body => !guard.seenBodies?.has(body) &&
    visionSample(guard, body, walls, body.isInShadow ? GUARD.shadowBodyVisionRange : GUARD.bodyVisionRange, halfArc));
  if (!body) return;
  (guard.seenBodies ??= new Set()).add(body);
  addSuspicion(world, guard, body, 'body', GUARD.bodySuspicion);
}

function noticeHostage(world, guard, walls, halfArc, dt) {
  for (const hostage of world.hostages ?? []) {
    if (!hostage.freed || !hostage.following) continue;
    const range = hostage.isInShadow ? GUARD.shadowBodyVisionRange : GUARD.bodyVisionRange;
    if (!visionSample(guard, hostage, walls, range, halfArc)) continue;
    if (guard.state === 'ALERT') {
      setGuardTarget(guard, hostage, 'hostage');
      rememberPlayerPosition(world, hostage);
    } else {
      addSuspicion(world, guard, hostage, 'hostage', dt / GUARD.closeDetectionTime);
    }
    return;
  }
}

function face(guard, point, dt) {
  if (guard.x !== point.x || guard.y !== point.y) {
    guard.angle = lerpAngle(guard.angle, Math.atan2(point.y - guard.y, point.x - guard.x), damp(GUARD.trackingTurn, dt));
  }
}

function updateResponse(world, guard, walls, dt) {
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
    guard.response = response = {
      goal: target, route: guardRoute(guard, target, walls), scanTime: 0, scanAngle: null, scanDirection: 1,
    };
  }
  const speed = alert ? GUARD.pursuitSpeed : GUARD.suspiciousSpeed;
  dt = walkRoute(world, guard, response.route, speed, dt);
  if (dt < 0) {
    guard.response = null;
    return;
  }
  if (response.route.length || guard.seesPlayer || dt <= 0) return;

  if (!alert && target.kind === 'lightSwitch' && restoreLightSwitch(world, guard, target.switchId)) {
    guard.suspicion = 0;
    resumePatrol(guard, walls);
    return;
  }

  const lookDelay = target.kind === 'coin' ? (guard.coinLookDelay ?? 0) : 0;
  const looking = Math.min(dt, lookDelay - (response.lookTime ?? 0));
  response.lookTime = (response.lookTime ?? 0) + looking;
  dt -= looking;
  if (dt <= 0) return;
  startLkpSearch(world, guard);
  response.scanAngle ??= guard.angle;
  response.scanTime += dt;
  const duration = alert ? GUARD.searchDuration : GUARD.investigateDuration;
  // Ease a full turn, then reverse for the next sweep. Both sides and the rear pass through the cone.
  const sweep = (1 - Math.cos(Math.PI * (response.scanTime / duration % 2))) / 2;
  guard.angle = response.scanAngle + response.scanDirection * TAU * sweep;
  if (alert) {
    // Keep the full alert during the LKP sweep, then step down into a suspicious scan.
    const excess = response.scanTime - duration;
    if (excess >= -1e-9) {
      if (facilityAlarmActive(world)) {
        const point = world.security.lastKnownPosition ?? target;
        setGuardTarget(guard, point, 'alarm', true);
        guard.response = null;
        return;
      }
      guard.state = 'SUSPICIOUS';
      guard.suspicion = Math.max(GUARD.suspiciousThreshold, 1 - Math.max(1e-9, GUARD.suspicionDecay * excess));
      guard.confirmedDetection = false;
      response.scanTime = 0;
      response.scanAngle = guard.angle;
      response.scanDirection *= -1;
      world.audio?.playGuardSuspicious();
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
  const left = walkRoute(world, guard, run.route, GUARD.patrolSpeed * SECURITY.panel.runSpeedScale, dt);
  if (left < 0) {
    guard.alarmRun = null;
    return false;
  }
  if (!run.route.length) {
    face(guard, run.panel, left);
    run.elapsed += left;
    if (run.elapsed >= SECURITY.panel.activationTime - 1e-9) triggerFacilityAlarm(world, guard);
  }
  return true;
}

function leaveFootstepEcho(world, guard, x, y) {
  const moved = Math.hypot(guard.x - x, guard.y - y);
  if (moved <= 1e-6) return;
  guard.footstepDistance = (guard.footstepDistance ?? 0) - moved;
  if (guard.footstepDistance > 0) return;
  guard.footstepDistance += GUARD_FOOTSTEP.stride;

  const { player } = world;
  const dx = guard.x - player.x, dy = guard.y - player.y;
  const distance = Math.hypot(dx, dy);
  if (distance > GUARD_FOOTSTEP.range || distance <= 1e-6) return;
  let seam = Infinity;
  for (const wall of solidObstacles(world)) {
    seam = Math.min(seam, segmentAabbTime(player.x, player.y, guard.x, guard.y, wall));
  }
  if (seam >= 1) return;
  // Place the ripple just in front of the occluder, facing the listener. It
  // remains visible even if the wall slab covers the true source on screen.
  const edge = Math.max(0, seam - 4 / distance);
  (world.guardFootsteps ??= []).push({
    x: player.x + dx * edge, y: player.y + dy * edge,
    heading: Math.atan2(-dy, -dx), guard, age: 0,
  });
}

const cachedNavigation = new WeakMap();

function navigationFor(world, guard) {
  const walls = guardObstacles(world, guard);
  const previous = cachedNavigation.get(guard);
  if (previous?.length === walls.length && previous.every((wall, i) => wall === walls[i])) return walls;
  cachedNavigation.set(guard, [...walls]);
  if (!previous) return walls;
  // Clearance and the open leaf can change which routes are reachable.
  if (guard.patrol) guard.patrol.route = null;
  if (guard.response && (guard.response.route.length || guard.x !== guard.response.goal.x ||
      guard.y !== guard.response.goal.y)) guard.response = null;
  guard.alarmRun = null;
  guard.alarmChecked = false;
  return walls;
}

export function updateGuards(world, dt) {
  const { player, guards, bodies = [] } = world;
  const echoes = world.guardFootsteps;
  for (let i = (echoes?.length ?? 0) - 1; i >= 0; i--) {
    if ((echoes[i].age += dt) >= GUARD_FOOTSTEP.lifetime) echoes.splice(i, 1);
  }
  updateConcealment(world);
  for (const guard of guards) {
    guard.postX ??= guard.x;
    guard.postY ??= guard.y;
    guard.seesPlayer = false;
    if (!isGuardActive(guard, player)) {
      guard.alarmRun = null;
      guard.pace = 0;
      guard.footstepDistance = 0;
      guard.lastPlayerSight = null;
      guard.stun = Math.max(0, guard.stun - dt);
      continue;
    }

    guard.sweepTime += dt;
    const walls = solidObstacles(world);
    const halfArc = guardVisionHalfArc(world, guard, player);
    const vision = visionSample(guard, player, walls, guardDetectionRange(guard, player), halfArc);
    const distance = vision?.distance ?? Math.hypot(player.x - guard.x, player.y - guard.y);
    const peripheral = !vision && peripheralSight(world, guard, player, walls, distance);
    guard.seesPlayer = !!vision || peripheral;
    if (guard.seesPlayer) refreshAlarmTimer(world);
    if (guard.seesPlayer && guard.state !== 'ALERT') {
      let rate = GUARD.peripheralSuspicionRate;
      if (vision) {
        const range = guard.visionRange ?? GUARD.visionRange;
        const depth = clamp((distance - GUARD.closeVisionRange) / Math.max(1, range - GUARD.closeVisionRange), 0, 1);
        const difficulty = Math.max(depth, halfArc ? vision.offset / halfArc : 0);
        const exposureTime = GUARD.closeDetectionTime + (GUARD.edgeDetectionTime - GUARD.closeDetectionTime) * difficulty;
        rate = 1 / exposureTime;
      }
      rate *= guardSuspicionScale(player);
      addSuspicion(world, guard, player, 'player', dt * rate);
    } else if (guard.state === 'PATROL' && world.corpseAwareness !== false) {
      discoverBody(world, guard, bodies, walls, guardVisionHalfArc(world, guard));
    }
    if (!guard.seesPlayer) noticeHostage(world, guard, walls, guardVisionHalfArc(world, guard), dt);
    if (guard.seesPlayer && guard.state === 'ALERT') {
      setGuardTarget(guard, player, 'player');
      rememberPlayerPosition(world, player);
      recordDetection(world, guard);
    }
    trackPlayerSight(world, guard, guard.seesPlayer, guard.state === 'PATROL' ? null : guard.state === 'ALERT');

    const navigation = navigationFor(world, guard);
    const { x, y } = guard;
    if (guard.alertReact > 0) {
      guard.alertReact = Math.max(0, guard.alertReact - dt);
      guard.pace = 0;
      if (guard.target) face(guard, guard.seesPlayer ? player : guard.target, dt);
      else if (guard.seesPlayer) face(guard, player, dt);
      leaveFootstepEcho(world, guard, x, y);
      continue;
    }
    const closeContact = guard.seesPlayer && distance <= GUARD.alertProximityRange;
    if (closeContact) guard.alarmRun = null;
    if (guard.state === 'ALERT' && !closeContact && updateAlarmRun(world, guard, dt)) {
      leaveFootstepEcho(world, guard, x, y);
      continue;
    }
    if (guard.state === 'PATROL') {
      if (!guard.seesPlayer) {
        guard.suspicion = Math.max(0, guard.suspicion - dt * GUARD.suspicionDecay);
        updatePatrol(world, guard, navigation, dt);
      }
    } else {
      updateResponse(world, guard, navigation, dt);
    }
    if (guard.seesPlayer) face(guard, player, dt);
    leaveFootstepEcho(world, guard, x, y);
  }

  // Include transitions from hearing, camera dispatch and grazes. Snapshot each step's calls
  // so an ally that alerts in response cannot make the broadcast order depend on guard order.
  const shouts = [];
  for (const guard of guards) {
    if (guard.alertShout) {
      shouts.push(guard.alertShout);
      guard.alertShout = null;
    }
  }
  for (const { x, y } of shouts) {
    emitSound(world, x, y, SOUND.shout, 'shout');
  }
}
