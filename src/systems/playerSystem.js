import { AIM, CQC, GUARD, INPUT, MOVEMENT, SECURITY, SOUND, WEAPON } from '../config.js';
import { addTrauma, screenToWorld } from '../core/camera.js';
import {
  angleDiff, clamp, damp, hasLineOfSight, isCirclePathClear, lerpAngle,
  moveCircle, segmentAabbTime, segmentCircleTime,
} from '../core/math.js';
import { emitSound, updateFootsteps } from './acoustics.js';
import { dropKeycard, solidObstacles } from './doorSystem.js';
import { canTakedown, visibleGuards } from './guardAI.js';
import { alertGuard, recordDetection, rememberPlayerPosition } from './guardAwareness.js';
import { disableCamera } from './securitySystem.js';
import { trainingShotAllowed } from './tutorialSystem.js';
import { cornerPeek, playerCanSee } from './visibilitySystem.js';

export const isLocked = player => player.focus >= AIM.lockThreshold;

export function resolveAim(world, input, view, aiming = false) {
  const { player } = world;
  const bearing = point => Math.atan2(point.y - player.y, point.x - player.x);
  const point = input.kind === 'pointer' ? screenToWorld(input, view) : null;
  const angle = point && Math.hypot(point.x - player.x, point.y - player.y) >= 1
    ? bearing(point)
    : input.kind === 'angle' ? input.angle : player.angle;

  if (!aiming || !player.autoLockEnabled) return { angle, target: null };

  const walls = solidObstacles(world);
  const visible = visibleGuards(world, AIM.range, angle);
  const cameras = (world.security?.cameras ?? [])
    .map(camera => ({ camera, distance: Math.hypot(camera.x - player.x, camera.y - player.y) }))
    .filter(({ camera, distance }) => !camera.disabled && distance <= AIM.range &&
      playerCanSee(player, camera, walls, player, angle))
    .sort((a, b) => a.distance - b.distance)
    .map(({ camera }) => camera);
  if (input.kind === 'auto') {
    const target = visible[0] ?? cameras[0] ?? null;
    return { angle: target ? bearing(target) : angle, target };
  }

  let target = null;
  let nearestArc = AIM.assistArc;
  for (const candidate of [...visible, ...cameras]) {
    const offset = Math.abs(angleDiff(angle, bearing(candidate)));
    if (offset >= nearestArc) continue;
    nearestArc = offset;
    target = candidate;
  }
  // Smooth pull toward the target, falling off to zero at the edge of the assist arc.
  const locked = isLocked(player);
  const core = locked ? AIM.lockAssistArc : 0;
  const ratio = clamp((AIM.assistArc - nearestArc) / (AIM.assistArc - core), 0, 1);
  const pull = ratio * ratio * (3 - 2 * ratio);
  return {
    angle: target ? lerpAngle(angle, bearing(target), pull) : angle,
    target: !locked || nearestArc <= core ? target : null,
  };
}

function movePlayer(world, movement, aiming, dt) {
  const { player } = world;
  const { x, y, tilt, silent } = movement;
  const cap = Math.min(
    MOVEMENT.maxRunSpeed * (tilt || 1),
    silent ? MOVEMENT.defaultWalkSpeed : Infinity,
    aiming ? MOVEMENT.defaultWalkSpeed * MOVEMENT.aimWalkScale : Infinity,
  );
  // Use lighter drag under input so the lower thrust can still reach the sprint cap.
  const friction = Math.exp(-(tilt ? MOVEMENT.driveFriction : MOVEMENT.friction) * dt);
  const thrust = MOVEMENT.acceleration * tilt * dt;
  player.vx = (player.vx + x * thrust) * friction;
  player.vy = (player.vy + y * thrust) * friction;

  const speed = Math.hypot(player.vx, player.vy);
  if (speed > cap) {
    const scale = cap / speed;
    player.vx *= scale;
    player.vy *= scale;
  }
  moveCircle(player, solidObstacles(world), dt);
  // The cap is exact; repeated diagonal normalization can otherwise exceed it by an ulp.
  player.speed = Math.min(cap, Math.hypot(player.vx, player.vy));
}

function cqcOpportunity(world) {
  const { player, guards } = world;
  const walls = solidObstacles(world);
  if (player.lunge) return null;
  let best = null;
  let reach = CQC.reach;
  for (const guard of guards) {
    if (!canTakedown(guard)) continue;
    if (guard.trainingRole && (guard.trainingRole !== 'coin-guard' || world.tutorial.step !== 3)) continue;
    const dx = player.x - guard.x;
    const dy = player.y - guard.y;
    const distance = Math.hypot(dx, dy);
    if (distance === 0 || distance > reach) continue;
    if (Math.abs(angleDiff(guard.angle + Math.PI, Math.atan2(dy, dx))) > CQC.halfArc) continue;
    if (!hasLineOfSight(player.x, player.y, guard.x, guard.y, walls)) continue;

    const x = guard.x - Math.cos(guard.angle) * CQC.grabOffset;
    const y = guard.y - Math.sin(guard.angle) * CQC.grabOffset;
    if (!isCirclePathClear(player.x, player.y, x, y, player.radius, walls)) continue;
    best = { guard, x, y };
    reach = distance;
  }
  return best;
}

export function updateCqcCandidate(world) {
  world.cqcCandidate = cqcOpportunity(world)?.guard ?? null;
}

export function tryTakedown(world) {
  const opportunity = cqcOpportunity(world);
  if (!opportunity) return false;
  const { player } = world;
  player.lunge = { ...opportunity, startX: player.x, startY: player.y, elapsed: 0 };
  player.vx = player.vy = player.speed = player.focus = 0;
  world.cqcCandidate = null;
  world.aimTarget = null;
  emitSound(world, opportunity.guard.x, opportunity.guard.y, SOUND.scuffle, 'scuffle');
  return true;
}

function updateLunge(world, dt) {
  const { player, guards, camera } = world;
  const lunge = player.lunge;
  const index = guards.indexOf(lunge.guard);
  if (index === -1) {
    player.lunge = null;
    return;
  }
  lunge.elapsed += dt;
  const progress = Math.min(1, lunge.elapsed / CQC.duration);
  const ease = 1 - (1 - progress) ** 2;
  player.x = lunge.startX + (lunge.x - lunge.startX) * ease;
  player.y = lunge.startY + (lunge.y - lunge.startY) * ease;
  player.angle = lerpAngle(player.angle, lunge.guard.angle, damp(AIM.turnSpeed, dt));
  if (progress === 1) {
    leaveBody(world, index, false);
    player.lunge = null;
    addTrauma(camera, CQC.trauma);
  }
}

export function updatePlayer(world, controls, dt) {
  const { player } = world;
  player.fireCooldown = Math.max(0, player.fireCooldown - dt);
  player.bloom = Math.max(0, player.bloom - WEAPON.bloomDecay * dt);
  if (player.lunge) {
    world.peekCandidate = null;
    updateLunge(world, dt);
    return;
  }

  const { movement, aiming, aim, view } = controls;
  movePlayer(world, movement, aiming, dt);
  const focusRate = player.speed < AIM.stationarySpeed ? AIM.stationaryRate : AIM.movingRate;
  player.focus = clamp(player.focus + (aiming ? focusRate : -AIM.decay) * dt, 0, 1);
  const directed = aiming || (!movement.tilt && aim.kind === 'pointer');
  const resolved = directed ? resolveAim(world, aim, view, aiming) : null;
  const walking = movement.tilt > 0.1 && (!resolved || (aim.kind === 'auto' && !resolved.target));
  const angle = walking ? Math.atan2(movement.y, movement.x) : resolved?.angle ?? player.angle;
  const stickTurn = INPUT.minAimTurnScale + (1 - INPUT.minAimTurnScale) * (aim.strength ?? 1);
  player.angle = lerpAngle(player.angle, angle, damp(AIM.turnSpeed * (walking ? 0.75 : stickTurn), dt));
  world.aimTarget = resolved?.target ?? null;
  world.peekCandidate = cornerPeek(player, solidObstacles(world));
  updateFootsteps(world, dt);
}

export function reload(world) {
  const { player } = world;
  const load = Math.min(WEAPON.magazine - player.ammo, player.reserve);
  if (player.lunge || load <= 0) return;
  player.ammo += load;
  player.reserve -= load;
  player.focus = 0;
  emitSound(world, player.x, player.y, SOUND.reload, 'reload');
}

export function fireShot(world, angle, random = Math.random) {
  const { player, bullets, camera } = world;
  if (player.fireCooldown > 0 || player.lunge) return;
  if (player.ammo === 0) {
    player.fireCooldown = WEAPON.dryCooldown;
    emitSound(world, player.x, player.y, SOUND.dry, 'dry');
    return 'dry';
  }

  const profile = player.suppressed ? WEAPON.suppressed : WEAPON.loud;
  const spread = WEAPON.spread * (1 - player.focus) + player.bloom;
  const shotAngle = angle + (random() - 0.5) * spread;
  const kickX = Math.cos(angle) * profile.kick;
  const kickY = Math.sin(angle) * profile.kick;
  bullets.push({
    x: player.x,
    y: player.y,
    origin: { x: player.x, y: player.y },
    vx: Math.cos(shotAngle) * profile.speed,
    vy: Math.sin(shotAngle) * profile.speed,
    lethal: isLocked(player),
    suppressed: player.suppressed,
    drift: (random() - 0.5) * WEAPON.falloffSpread,
    life: WEAPON.bulletLife,
    traveled: 0,
  });
  if (world.mission) world.mission.metrics.shotsFired++;
  player.angle += angleDiff(player.angle, angle);
  player.vx -= kickX;
  player.vy -= kickY;
  player.ammo--;
  player.fireCooldown = profile.cooldown;
  player.focus = 0;
  player.bloom = Math.min(WEAPON.maxBloom, player.bloom + profile.bloom);
  addTrauma(camera, profile.trauma);
  const sound = player.suppressed ? 'suppressed' : 'loud';
  emitSound(world, player.x, player.y, profile.sound, sound);
  return sound;
}

function leaveBody(world, index, lethal) {
  const [guard] = world.guards.splice(index, 1);
  const { x, y, angle } = guard;
  (world.bodies ??= []).push({ x, y, angle, lethal });
  dropKeycard(world, guard);
  if (world.mission) {
    if (lethal) world.mission.metrics.kills++;
    else world.mission.metrics.takedowns++;
  }
}

function advanceBullet(world, bullet, walls, step) {
  const { guards } = world;
  const x = bullet.x + bullet.vx * step, y = bullet.y + bullet.vy * step;
  let impact = Infinity;
  for (const wall of walls) {
    impact = Math.min(impact, segmentAabbTime(bullet.x, bullet.y, x, y, wall));
  }

  let hit = -1;
  for (let g = 0; g < guards.length; g++) {
    const { x: gx, y: gy } = guards[g];
    const t = segmentCircleTime(bullet.x, bullet.y, x, y, gx, gy, GUARD.hitRadius);
    if (t < impact) {
      hit = g;
      impact = t;
    }
  }
  let hitCamera = null;
  for (const camera of world.security?.cameras ?? []) {
    if (camera.disabled) continue;
    const t = segmentCircleTime(bullet.x, bullet.y, x, y, camera.x, camera.y, SECURITY.camera.hitRadius);
    if (t < impact) {
      hitCamera = camera;
      impact = t;
    }
  }

  // Use the target center so the edge of a hitbox cannot extend lethal range.
  const origin = bullet.origin ?? world.player;
  const withinDamageRange = target => Math.hypot(target.x - origin.x, target.y - origin.y) <= WEAPON.lethalRange;
  if (hitCamera) {
    if (withinDamageRange(hitCamera)) disableCamera(world, hitCamera);
    else emitSound(world, hitCamera.x, hitCamera.y, SOUND.impact, 'impact');
  } else if (hit !== -1) {
    const guard = guards[hit];
    if (!trainingShotAllowed(world, guard, bullet)) return true;
    if (bullet.lethal && withinDamageRange(guard)) {
      if (guard.trainingRole === 'final-target') world.tutorial.finalShot = true;
      leaveBody(world, hit, true);
    } else {
      guard.stun = GUARD.grazeStun;
      guard.seesPlayer = false;
      guard.alarmRun = null;
      alertGuard(guard, origin, 'loud', { redirect: true });
      rememberPlayerPosition(world, origin);
      recordDetection(world, guard);
    }
  } else if (impact !== Infinity) {
    emitSound(world, bullet.x + (x - bullet.x) * impact, bullet.y + (y - bullet.y) * impact, SOUND.impact, 'impact');
  }
  bullet.x = x;
  bullet.y = y;
  return impact !== Infinity;
}

export function updateBullets(world, dt) {
  const { bullets } = world;
  const walls = solidObstacles(world);
  for (let i = bullets.length - 1; i >= 0; i--) {
    const bullet = bullets[i];
    const speed = Math.hypot(bullet.vx, bullet.vy);
    bullet.traveled ??= 0;
    let remaining = Math.min(dt, bullet.life, (WEAPON.maxRange - bullet.traveled) / speed);
    let hit = false;
    // Split the sweep at the falloff edge so results don't depend on frame size.
    while (remaining > 1e-9 && !hit) {
      if (bullet.traveled >= WEAPON.falloffStart && !bullet.drifted) {
        const angle = Math.atan2(bullet.vy, bullet.vx) + (bullet.drift ?? 0);
        bullet.vx = Math.cos(angle) * speed;
        bullet.vy = Math.sin(angle) * speed;
        bullet.drifted = true;
      }
      const step = bullet.drifted ? remaining : Math.min(remaining, (WEAPON.falloffStart - bullet.traveled) / speed);
      hit = advanceBullet(world, bullet, walls, step);
      bullet.traveled += speed * step;
      if (Math.abs(bullet.traveled - WEAPON.falloffStart) < 1e-9) bullet.traveled = WEAPON.falloffStart;
      bullet.life -= step;
      remaining -= step;
    }
    if (hit || bullet.life <= 1e-9 || bullet.traveled >= WEAPON.maxRange - 1e-9) bullets.splice(i, 1);
  }
}
