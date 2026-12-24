import { AIM, BODY_DRAG, CQC, GUARD, INPUT, JUICE, LIGHTING, LOOP, MOVEMENT, SECURITY, SOUND, WEAPON, WEAPON_CARRY } from '../config.js';
import { addShotKick, addTrauma, screenToWorld } from '../core/camera.js';
import {
  angleDiff, clamp, damp, hasLineOfSight, isCirclePathClear, lerpAngle,
  moveCircle, segmentAabbTime, segmentCircleTime, TAU,
} from '../core/math.js';
import { emitSound, updateFootsteps } from './acoustics.js';
import {
  canOperateDoor, doorAction, doorCandidate, dropKeycard, interactDoor,
  playerMovementObstacles, solidObstacles,
} from './doorSystem.js';
import { hostageCandidate, freeHostage } from './escortSystem.js';
import { canTakedown, visibleGuards } from './guardAI.js';
import { alertGuard, recordDetection, rememberPlayerPosition } from './guardAwareness.js';
import { flashHit, hitstop, knockBack, shotJuice, sparkImpact, updateRunDust } from './juiceSystem.js';
import { flipLightSwitch, lightSwitchCandidate, shatterLight } from './lightingSystem.js';
import { missionEnded, objectiveInReach, startObjectiveInteraction } from './missionSystem.js';
import { disableCamera, sabotageCandidate, startSabotage } from './securitySystem.js';
import { hitVip, killVip, liveVip } from './vipSystem.js';
import { cornerPeek, playerCanSee } from './visibilitySystem.js';

export const isLocked = player => player.focus >= AIM.lockThreshold;

export function resolveAim(world, input, view, aiming = false) {
  const { player } = world;
  const bearing = point => Math.atan2(point.y - player.y, point.x - player.x);
  const point = input.kind === 'pointer' ? screenToWorld(input, view) : null;
  const angle = point && Math.hypot(point.x - player.x, point.y - player.y) >= 1
    ? bearing(point)
    : input.kind === 'angle' ? input.angle : player.angle;

  if (!aiming || (!player.autoLockEnabled && !world.targets?.length)) return { angle, target: null };

  const walls = solidObstacles(world);
  // The range's narrow magnetic assist is independent of snapping to live enemies.
  const assistArc = 0.18;
  let bullseye = null, offset = assistArc;
  for (const target of world.targets ?? []) {
    if (target.destroyed || Math.hypot(target.x - player.x, target.y - player.y) > AIM.range ||
        !hasLineOfSight(player.x, player.y, target.x, target.y, walls)) continue;
    const gap = Math.abs(angleDiff(angle, bearing(target)));
    if (gap >= offset) continue;
    bullseye = target;
    offset = gap;
  }
  if (bullseye) {
    const ratio = 1 - offset / assistArc;
    return { angle: lerpAngle(angle, bearing(bullseye), ratio * ratio * (3 - 2 * ratio)), target: bullseye };
  }

  if (!player.autoLockEnabled) return { angle, target: null };
  const visible = visibleGuards(world, AIM.range).filter(guard => guard.shootable !== false);
  const vip = liveVip(world);
  const vipTarget = vip && Math.hypot(vip.x - player.x, vip.y - player.y) <= AIM.range &&
    playerCanSee(player, vip, walls) ? vip : null;
  const cameras = (world.security?.cameras ?? [])
    .map(camera => ({ camera, distance: Math.hypot(camera.x - player.x, camera.y - player.y) }))
    .filter(({ camera, distance }) => !camera.disabled && camera.shootable !== false && distance <= AIM.range &&
      playerCanSee(player, camera, walls))
    .sort((a, b) => a.distance - b.distance)
    .map(({ camera }) => camera);
  if (input.kind === 'auto') {
    const target = visible[0] ?? vipTarget ?? cameras[0] ?? null;
    return { angle: target ? bearing(target) : angle, target };
  }

  let target = null;
  let nearestArc = AIM.assistArc;
  for (const candidate of [...visible, ...(vipTarget ? [vipTarget] : []), ...cameras]) {
    const gap = Math.abs(angleDiff(angle, bearing(candidate)));
    if (gap >= nearestArc) continue;
    nearestArc = gap;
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

function slewVelocity(player, tx, ty, time, dt) {
  if (player.rampTx !== tx || player.rampTy !== ty) {
    player.rampTx = tx;
    player.rampTy = ty;
    player.rampSpan = 0;
  }
  const dx = tx - player.vx, dy = ty - player.vy;
  const gap = Math.hypot(dx, dy);
  if (gap <= 1e-9) {
    player.vx = tx;
    player.vy = ty;
    player.rampSpan = Math.hypot(tx, ty);
    return;
  }
  // Keep the ramp rate tied to the span of this change, not the shrinking remainder.
  const span = Math.max(Math.hypot(tx, ty), Math.hypot(player.vx, player.vy), player.rampSpan ?? 0, 1e-6);
  player.rampSpan = span;
  const maxDelta = time > 0 ? span / time * dt : gap;
  if (gap <= maxDelta) {
    player.vx = tx;
    player.vy = ty;
    player.rampSpan = Math.hypot(tx, ty);
    return;
  }
  player.vx += dx / gap * maxDelta;
  player.vy += dy / gap * maxDelta;
}

function movePlayer(player, walls, movement, aiming, dt) {
  const { x, y, tilt, silent } = movement;
  const cap = Math.min(
    MOVEMENT.maxRunSpeed * (tilt || 1),
    silent ? MOVEMENT.silentWalkCap : Infinity,
    aiming ? MOVEMENT.silentWalkCap * MOVEMENT.aimWalkScale : Infinity,
    player.draggedBody ? BODY_DRAG.speed : Infinity,
  );
  const step = Math.min(Math.max(dt, 0), LOOP.maxFrame);
  const desired = tilt > 0 ? cap : 0;
  const current = Math.hypot(player.vx, player.vy);
  const reversing = tilt > 0 && player.vx * x + player.vy * y < -1e-6;
  const ramp = tilt > 0 && (reversing || desired > current + 1e-6) ? MOVEMENT.accelTime : MOVEMENT.decelTime;
  slewVelocity(player, tilt > 0 ? x * desired : 0, tilt > 0 ? y * desired : 0, ramp, step);

  const speed = Math.hypot(player.vx, player.vy);
  if (speed > cap) {
    const scale = cap / speed;
    player.vx *= scale;
    player.vy *= scale;
  }
  moveCircle(player, walls, dt);
  // The cap is exact; repeated diagonal normalization can otherwise exceed it by an ulp.
  player.speed = Math.min(cap, Math.hypot(player.vx, player.vy));
}

function bodyCandidate(world, accepts) {
  const { player } = world;
  const walls = solidObstacles(world);
  let best = null, nearest = BODY_DRAG.reach;
  for (const body of world.bodies ?? []) {
    if (accepts && !accepts(body)) continue;
    const distance = Math.hypot(player.x - body.x, player.y - body.y);
    if (distance > nearest || !hasLineOfSight(player.x, player.y, body.x, body.y, walls)) continue;
    best = body;
    nearest = distance;
  }
  return best;
}

function bodyAction(world) {
  const { player } = world;
  if (player.draggedBody) return { kind: 'DROP', target: player.draggedBody };
  const body = bodyCandidate(world);
  return body ? { kind: 'DRAG', target: body } : null;
}

function lightAction(world) {
  const control = lightSwitchCandidate(world);
  return control ? { kind: 'SWITCH LIGHT', target: control } : null;
}

export function environmentalAction(world) {
  return world.player.lunge ? null : lightAction(world) ?? bodyAction(world);
}

export function dropBody({ player }) {
  player.draggedBody = null;
}

export function interactEnvironment(world, expectedKind) {
  if (world.player.lunge) return false;
  const action = expectedKind === 'SWITCH LIGHT' ? lightAction(world) :
    expectedKind ? bodyAction(world) : environmentalAction(world);
  if (!action || (expectedKind && action.kind !== expectedKind)) return false;
  return performEnvironmentAction(world, action);
}

function performEnvironmentAction(world, action) {
  if (action.kind === 'SWITCH LIGHT') return flipLightSwitch(world, action.target);
  if (action.kind === 'DROP GUN') return dropWeapon(world);
  if (action.kind === 'TAKE GUN') return takeWeapon(world);
  if (action.kind === 'ESCORT') return freeHostage(world, action.target);
  const { player } = world;
  if (action.kind === 'DROP') {
    dropBody(world);
  } else {
    const body = action.target;
    body.knockback = null;
    player.draggedBody = body;
    player.dragAngle = body.x === player.x && body.y === player.y ? player.angle :
      Math.atan2(player.y - body.y, player.x - body.x);
  }
  return true;
}

export function canDropWeapon(world) {
  const { player } = world;
  if (!player || player.armed === false || player.weaponLock > 0 || player.lunge) return false;
  if (world.requireUnarmedExtract || world.mission?.requireUnarmedExtract) return true;
  const reach = (player.radius ?? 16) + WEAPON_CARRY.dropReach;
  for (const det of world.metalDetectors ?? []) {
    if (!det || !Number.isFinite(det.x) || !Number.isFinite(det.y)) continue;
    const w = det.w ?? 0, h = det.h ?? 0;
    const cx = Math.min(det.x + w, Math.max(det.x, player.x));
    const cy = Math.min(det.y + h, Math.max(det.y, player.y));
    if ((player.x - cx) ** 2 + (player.y - cy) ** 2 <= reach * reach) return true;
  }
  return false;
}

export function droppedWeaponCandidate(world) {
  const { player, droppedWeapon } = world;
  if (!droppedWeapon || player.armed !== false || player.weaponLock > 0 || player.lunge) return null;
  const walls = solidObstacles(world);
  if (Math.hypot(player.x - droppedWeapon.x, player.y - droppedWeapon.y) > WEAPON_CARRY.dropReach) return null;
  if (!hasLineOfSight(player.x, player.y, droppedWeapon.x, droppedWeapon.y, walls)) return null;
  return droppedWeapon;
}

export function dropWeapon(world) {
  const { player } = world;
  if (player.armed === false || player.weaponLock > 0 || player.lunge) return false;
  world.droppedWeapon = { x: player.x, y: player.y, ammo: player.ammo, reserve: player.reserve };
  player.ammo = 0;
  player.reserve = 0;
  player.armed = false;
  player.weaponLock = WEAPON_CARRY.lockTime;
  return true;
}

export function takeWeapon(world) {
  const dropped = droppedWeaponCandidate(world);
  if (!dropped) return false;
  const { player } = world;
  player.ammo = dropped.ammo;
  player.reserve = dropped.reserve;
  player.armed = true;
  player.weaponLock = WEAPON_CARRY.lockTime;
  world.droppedWeapon = null;
  return true;
}

function updateDraggedBody(world, walls, dt, previousX, previousY) {
  const { player } = world;
  const body = player.draggedBody;
  if (!body) return;
  const blend = damp(BODY_DRAG.followRate, dt);
  if (player.speed > 1) player.dragAngle = lerpAngle(player.dragAngle, Math.atan2(player.vy, player.vx), blend);
  const { x, y } = body;
  const nextX = x + player.x - previousX + (previousX - Math.cos(player.dragAngle) * BODY_DRAG.offset - x) * blend;
  const nextY = y + player.y - previousY + (previousY - Math.sin(player.dragAngle) * BODY_DRAG.offset - y) * blend;
  // Keep the body on its own side of a wall even if the player cuts a corner.
  const drag = { x, y, radius: BODY_DRAG.radius, vx: (nextX - x) / dt, vy: (nextY - y) / dt };
  moveCircle(drag, walls, dt);
  if (isCirclePathClear(x, y, drag.x, drag.y, BODY_DRAG.radius, walls)) {
    body.x = drag.x;
    body.y = drag.y;
  }
  if (Math.hypot(body.x - x, body.y - y) > 0.1) {
    body.angle = lerpAngle(body.angle, player.dragAngle, blend);
    body.dragMark = { x: body.x, y: body.y, angle: Math.atan2(body.y - y, body.x - x), life: BODY_DRAG.markDuration };
  }
  if (Math.hypot(body.x - player.x, body.y - player.y) > BODY_DRAG.maxSeparation) dropBody(world);
}

function cqcOpportunity(world, accepts) {
  const { player, guards } = world;
  if (player.lunge) return null;
  const walls = solidObstacles(world);
  const movement = playerMovementObstacles(world);
  let best = null;
  let reach = CQC.reach;
  for (const guard of guards) {
    if (!canTakedown(guard) || (accepts && !accepts(guard))) continue;
    const dx = player.x - guard.x;
    const dy = player.y - guard.y;
    const distance = Math.hypot(dx, dy);
    if (distance === 0 || distance > reach) continue;
    if (Math.abs(angleDiff(guard.angle + Math.PI, Math.atan2(dy, dx))) > CQC.halfArc) continue;
    if (!hasLineOfSight(player.x, player.y, guard.x, guard.y, walls)) continue;

    const x = guard.x - Math.cos(guard.angle) * CQC.grabOffset;
    const y = guard.y - Math.sin(guard.angle) * CQC.grabOffset;
    if (!isCirclePathClear(player.x, player.y, x, y, player.radius, movement)) continue;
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
  return startTakedown(world, opportunity);
}

function startTakedown(world, opportunity) {
  dropBody(world);
  const { player } = world;
  player.lunge = { ...opportunity, startX: player.x, startY: player.y, elapsed: 0 };
  player.vx = player.vy = player.speed = player.focus = 0;
  world.cqcCandidate = null;
  world.aimTarget = null;
  emitSound(world, opportunity.guard.x, opportunity.guard.y, SOUND.scuffle, 'scuffle');
  return true;
}

// Find the next-nearest target only when a caller asks for it. Most frames
// query no more than two actions, including overlaps within a priority tier.
function* nearestActions(find, describe, subject = value => value) {
  let used;
  const accepts = candidate => !used?.has(candidate);
  for (let target; (target = find(accepts));) {
    yield describe(target);
    (used ??= new Set()).add(subject(target));
  }
}

// Yield in tactical order so the HUD and every input share one decision.
export function* contextualActions(world, moving = false) {
  if (world.player.lunge || missionEnded(world.mission)) return;
  yield* nearestActions(accepts => cqcOpportunity(world, accepts),
    target => ({ kind: 'takedown', label: 'TAKEDOWN', target }), opportunity => opportunity.guard);
  yield* nearestActions(accepts => sabotageCandidate(world, accepts),
    target => ({ kind: 'panel', label: target.linkedCameraId ? 'DISABLE CAM' : 'SABOTAGE', target }));
  if (!moving) yield* nearestActions(accepts => objectiveInReach(world, 'SABOTAGE', accepts),
    target => ({ kind: 'objective', label: 'HACK', target }));
  yield* nearestActions(accepts => doorCandidate(world, door => accepts(door) && canOperateDoor(world, door)),
    target => ({ kind: 'door', label: doorAction(world, target), target }));
  if (!moving) yield* nearestActions(accepts => objectiveInReach(world, 'INTEL', accepts),
    target => ({ kind: 'objective', label: 'COLLECT', target }));
  yield* nearestActions(accepts => hostageCandidate(world, accepts),
    target => ({ kind: 'ESCORT', label: 'FREE', description: 'ESCORT', target }));
  yield* nearestActions(accepts => lightSwitchCandidate(world, accepts),
    target => ({ kind: 'SWITCH LIGHT', label: 'LIGHT', description: 'SWITCH LIGHT', target }));
  if (world.player.draggedBody) {
    yield { kind: 'DROP', label: 'DROP', description: 'DROP BODY', target: world.player.draggedBody };
  } else {
    yield* nearestActions(accepts => bodyCandidate(world, accepts),
      target => ({ kind: 'DRAG', label: 'DRAG', description: 'DRAG BODY', target }));
  }
  if (canDropWeapon(world)) {
    yield { kind: 'DROP GUN', label: 'GUN', description: 'DROP GUN', target: world.player };
  } else if (droppedWeaponCandidate(world)) {
    yield { kind: 'TAKE GUN', label: 'TAKE GUN', description: 'TAKE GUN', target: world.droppedWeapon };
  }
  // Keep door feedback available without masking an action that can work.
  yield* nearestActions(accepts => doorCandidate(world, door => accepts(door) && !canOperateDoor(world, door)), door => {
    const label = doorAction(world, door);
    const description = label !== 'LOCKED' ? undefined :
      door.keyColor ? `LOCKED (${door.keyColor} KEY)` : 'LOCKED · ACCESS REQUIRED';
    return { kind: 'door', label, target: door, description };
  });
}

export function interactContext(world, moving, secondary = false) {
  const actions = contextualActions(world, moving);
  let action = actions.next().value;
  if (secondary) action = actions.next().value;
  if (!action) return false;
  switch (action.kind) {
    case 'takedown': return startTakedown(world, action.target);
    case 'panel': return startSabotage(world, action.target);
    case 'door': return interactDoor(world, action.target);
    case 'objective': return startObjectiveInteraction(world, moving, action.target.type, action.target);
    case 'ESCORT':
    case 'DROP GUN':
    case 'TAKE GUN':
    default: return performEnvironmentAction(world, action);
  }
}

function updateLunge(world, dt) {
  const { player, guards } = world;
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
    const body = leaveBody(world, index, false);
    flashHit(body);
    knockBack(body, body.angle, JUICE.cqcKnockbackSpeed);
    player.lunge = null;
    hitstop(world, CQC.trauma);
    world.audio?.playTakedown();
  }
}

export function updateKoStaggers(world, dt) {
  const step = Math.max(dt, 0);
  for (let i = world.guards.length - 1; i >= 0; i--) {
    const guard = world.guards[i];
    if (!(guard.koTimer > 0)) continue;
    guard.koTimer = Math.max(0, guard.koTimer - step);
    if (guard.koTimer > 0) continue;
    const knock = guard.knockback;
    const angle = guard.koAngle ?? guard.angle;
    const body = leaveBody(world, i, true);
    flashHit(body);
    if (knock) body.knockback = knock;
    else knockBack(body, angle);
  }
  const vip = world.vip;
  if (vip?.koTimer > 0) {
    vip.koTimer = Math.max(0, vip.koTimer - step);
    if (vip.koTimer === 0) {
      const knock = vip.knockback;
      const angle = vip.koAngle ?? vip.angle ?? 0;
      const body = killVip(world, vip, true);
      if (body) {
        flashHit(body);
        if (knock) body.knockback = knock;
        else knockBack(body, angle);
      }
    }
  }
}

export function updatePlayer(world, controls, dt) {
  const { player } = world;
  player.fireCooldown = Math.max(0, player.fireCooldown - dt);
  player.weaponLock = Math.max(0, (player.weaponLock ?? 0) - dt);
  player.bloom = Math.max(0, player.bloom - WEAPON.bloomDecay * dt);
  for (const body of world.bodies ?? []) {
    if (body.dragMark && (body.dragMark.life -= dt) <= 0) body.dragMark = null;
  }
  if (player.lunge) {
    world.peekCandidate = null;
    updateLunge(world, dt);
    return;
  }

  const { movement, aiming, aim, view, peeking } = controls;
  if (peeking && player.draggedBody) dropBody(world);
  const walls = playerMovementObstacles(world);
  const { x, y } = player;
  movePlayer(player, walls, movement, aiming, dt);
  const focusRate = player.speed < AIM.stationarySpeed ? AIM.stationaryRate : AIM.movingRate;
  player.focus = clamp(player.focus + (aiming ? focusRate : -AIM.decay) * dt, 0, 1);
  const directed = aiming || (!movement.tilt && aim.kind === 'pointer');
  const resolved = directed ? resolveAim(world, aim, view, aiming) : null;
  const walking = movement.tilt > 0.1 && (!resolved || (aim.kind === 'auto' && !resolved.target));
  const angle = walking ? Math.atan2(movement.y, movement.x) : resolved?.angle ?? player.angle;
  const stickTurn = INPUT.minAimTurnScale + (1 - INPUT.minAimTurnScale) * (aim.strength ?? 1);
  const turn = AIM.turnSpeed * (walking ? 0.75 : stickTurn) * (player.draggedBody ? BODY_DRAG.turnScale : 1);
  player.angle = lerpAngle(player.angle, angle, damp(turn, dt));
  updateDraggedBody(world, walls, dt, x, y);
  world.aimTarget = resolved?.target ?? null;
  world.peekCandidate = cornerPeek(player, solidObstacles(world));
  updateFootsteps(world, dt);
  updateRunDust(world, player.x - x, player.y - y);
}

export function canReload({ player, tutorial }) {
  if (player.armed === false) return false;
  if (tutorial?.stage === 'range' && !tutorial.rangeReloaded && player.ammo > 0) return false;
  return !player.lunge && player.ammo < WEAPON.magazine && player.reserve > 0;
}

export function reload(world) {
  if (!canReload(world)) return;
  const { player, tutorial } = world;
  const load = Math.min(WEAPON.magazine - player.ammo, player.reserve);
  player.ammo += load;
  player.reserve -= load;
  player.focus = 0;
  if (tutorial?.stage === 'range') tutorial.rangeReloaded = true;
  emitSound(world, player.x, player.y, SOUND.reload, 'reload');
  world.audio?.playReload();
}

export function fireShot(world, angle, random = Math.random) {
  const { player, bullets, camera } = world;
  if (player.draggedBody) dropBody(world);
  if (player.fireCooldown > 0 || player.lunge) return;
  if (player.armed === false || player.ammo === 0) {
    player.fireCooldown = WEAPON.dryCooldown;
    emitSound(world, player.x, player.y, SOUND.dry, 'dry');
    world.audio?.playDryFire();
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
  shotJuice(world, angle, shotAngle);
  addTrauma(camera, profile.trauma);
  addShotKick(camera, angle, JUICE.shotKick * (player.suppressed ? 0.7 : 1));
  const sound = player.suppressed ? 'suppressed' : 'loud';
  emitSound(world, player.x, player.y, profile.sound, sound);
  world.audio?.playGunshot(player.suppressed);
  return sound;
}

function leaveBody(world, index, lethal) {
  const [guard] = world.guards.splice(index, 1);
  const { x, y, angle } = guard;
  const body = { x, y, angle, lethal, sourceGuard: guard };
  (world.bodies ??= []).push(body);
  dropKeycard(world, guard);
  if (world.mission) {
    if (lethal) world.mission.metrics.kills++;
    else world.mission.metrics.takedowns++;
  }
  return body;
}

const stopsOnImpact = kind => kind === 'guard' || kind === 'vip' || kind === 'camera' || kind === 'bullseye';

function wallSparkAngle(wall, x, y, back) {
  let distance = Infinity, normal = back;
  for (const [gap, angle] of [
    [x - wall.x, Math.PI], [wall.x + wall.w - x, 0],
    [y - wall.y, -Math.PI / 2], [wall.y + wall.h - y, Math.PI / 2],
  ]) {
    if (gap < distance) [distance, normal] = [gap, angle];
  }
  return lerpAngle(normal, back, 0.4);
}

function advanceBullet(world, bullet, walls, step, onTargetHit) {
  const { guards } = world;
  const x = bullet.x + bullet.vx * step, y = bullet.y + bullet.vy * step;
  let impact = Infinity, hit, kind;
  for (const wall of walls) {
    const t = segmentAabbTime(bullet.x, bullet.y, x, y, wall);
    if (t < impact) {
      hit = wall;
      kind = 'surface';
      impact = t;
    }
  }

  const consider = (target, radius, type) => {
    const t = segmentCircleTime(bullet.x, bullet.y, x, y, target.x, target.y, radius);
    if (t < impact) {
      // The bulb's generous hit area must not stick through a solid wall.
      if (type === 'light' && !hasLineOfSight(bullet.x + (x - bullet.x) * t,
        bullet.y + (y - bullet.y) * t, target.x, target.y, walls)) return;
      hit = target;
      kind = type;
      impact = t;
    }
  };
  for (const guard of guards) consider(guard, GUARD.hitRadius, 'guard');
  const vip = liveVip(world);
  if (vip) consider(vip, vip.hitRadius ?? GUARD.hitRadius, 'vip');
  for (const camera of world.security?.cameras ?? []) {
    if (!camera.disabled) consider(camera, SECURITY.camera.hitRadius, 'camera');
  }
  for (const target of world.targets ?? []) {
    if (!target.destroyed) consider(target, target.radius, 'bullseye');
  }
  for (const light of world.lights ?? []) {
    if (light.isOn && light.shootable) consider(light, LIGHTING.bulbHitRadius, 'light');
  }

  if (!kind) {
    bullet.x = x;
    bullet.y = y;
    return null;
  }
  const impactX = bullet.x + (x - bullet.x) * impact, impactY = bullet.y + (y - bullet.y) * impact;
  const direction = Math.atan2(bullet.vy, bullet.vx);
  if (stopsOnImpact(kind)) {
    hitstop(world);
    flashHit(hit);
  }
  if (kind === 'surface' || kind === 'camera') {
    const back = direction + Math.PI;
    sparkImpact(world, impactX, impactY, kind === 'surface' ? wallSparkAngle(hit, impactX, impactY, back) : back, kind === 'surface');
  }

  // Use the target center so the edge of a hitbox cannot extend lethal range.
  const origin = bullet.origin ?? world.player;
  const withinDamageRange = target => Math.hypot(target.x - origin.x, target.y - origin.y) <= WEAPON.lethalRange;
  if (kind === 'bullseye' && (!hit.requiresSuppressor || bullet.suppressed)) {
    hit.destroyed = true;
    emitSound(world, hit.x, hit.y, 26, 'impact');
    world.audio?.playTargetHit();
    onTargetHit?.();
  } else if (kind === 'camera' && hit.shootable !== false && withinDamageRange(hit)) {
    disableCamera(world, hit);
  } else if (kind === 'light') {
    shatterLight(world, hit);
  } else if (kind === 'guard' && hit.shootable !== false) {
    const guard = hit;
    if (guard.koTimer > 0) {
      // Already staggering toward KO; the round still stops on the body.
    } else if (bullet.lethal && withinDamageRange(guard)) {
      flashHit(guard);
      knockBack(guard, direction);
      guard.koTimer = JUICE.koStagger;
      guard.koAngle = direction;
      guard.seesPlayer = false;
      guard.lastPlayerSight = null;
      guard.alarmRun = null;
      guard.stun = 0;
    } else {
      knockBack(guard, direction);
      guard.stun = GUARD.grazeStun;
      guard.seesPlayer = false;
      guard.lastPlayerSight = null;
      guard.alarmRun = null;
      alertGuard(world, guard, origin, 'loud', { redirect: true });
      rememberPlayerPosition(world, origin);
      recordDetection(world, guard);
    }
  } else if (kind === 'vip') {
    hitVip(world, hit, bullet, direction, origin, withinDamageRange(hit));
  } else {
    emitSound(world, impactX, impactY, SOUND.impact, 'impact');
  }
  return kind;
}

export function updateBullets(world, dt, onTargetHit) {
  const { bullets } = world;
  const walls = solidObstacles(world);
  for (let i = bullets.length - 1; i >= 0; i--) {
    const bullet = bullets[i];
    const speed = Math.hypot(bullet.vx, bullet.vy);
    bullet.traveled ??= 0;
    let remaining = Math.min(dt, bullet.life, (WEAPON.maxRange - bullet.traveled) / speed);
    let hit = null;
    // Split the sweep at the falloff edge so results don't depend on frame size.
    while (remaining > 1e-9 && !hit) {
      if (bullet.traveled >= WEAPON.falloffStart && !bullet.drifted) {
        const angle = Math.atan2(bullet.vy, bullet.vx) + (bullet.drift ?? 0);
        bullet.vx = Math.cos(angle) * speed;
        bullet.vy = Math.sin(angle) * speed;
        bullet.drifted = true;
      }
      const step = bullet.drifted ? remaining : Math.min(remaining, (WEAPON.falloffStart - bullet.traveled) / speed);
      hit = advanceBullet(world, bullet, walls, step, onTargetHit);
      bullet.traveled += speed * step;
      if (Math.abs(bullet.traveled - WEAPON.falloffStart) < 1e-9) bullet.traveled = WEAPON.falloffStart;
      bullet.life -= step;
      remaining -= step;
    }
    if (hit || bullet.life <= 1e-9 || bullet.traveled >= WEAPON.maxRange - 1e-9) bullets.splice(i, 1);
    if (stopsOnImpact(hit)) return;
  }
}

export function drawTargets(ctx, targets, isVisible) {
  for (const target of targets) {
    const flashing = target.hitFlashTimer > 0;
    if ((target.destroyed && !flashing) || !isVisible(target)) continue;
    const { x, y, radius } = target;
    const rings = flashing ? [[1, '#fff']] : [[1, '#fff'], [0.84, '#dc2626'], [0.62, '#fff'], [0.41, '#dc2626'], [0.2, '#fff']];
    for (const [scale, color] of rings) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius * scale, 0, TAU);
      ctx.fill();
    }
  }
}
