import { GUARD, LIGHTING, SECURITY } from '../config.js';
import { clamp, hasLineOfSight, TAU } from '../core/math.js';
import { drawVisionCone, visionSample } from '../core/vision.js';
import { emitSound, showRipple } from './acoustics.js';
import { guardObstacles, solidObstacles } from './doorSystem.js';
import { alertGuard, noteDetection, rememberPlayerPosition, setGuardTarget } from './guardAwareness.js';
import { guardRoute } from './guardNavigation.js';
import { trackPlayerSight } from './juiceSystem.js';
import { updateConcealment } from './lightingSystem.js';

export const ALARM_LEVEL = { QUIET: 0, LOCAL: 1, FACILITY: 2 };
const { camera: cameraConfig, panel: panelConfig } = SECURITY;
const wallFacing = { east: 0, south: Math.PI / 2, west: Math.PI, north: -Math.PI / 2 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function advanceSweep(camera, dt) {
  const { minAngle, maxAngle, sweepSpeed, travelTime } = camera;
  if (!travelTime) return;
  const leg = travelTime + cameraConfig.sweepDwell;
  const elapsed = camera.sweepTime = (camera.sweepTime + dt) % (2 * leg);
  const travel = Math.min(elapsed % leg, travelTime) * sweepSpeed;
  camera.angle = elapsed < leg ? Math.min(minAngle + travel, maxAngle) : Math.max(maxAngle - travel, minAngle);
}

export function createSecurity(cameras = [], panels = []) {
  return {
    cameras: cameras.map(({ phase = 0, sweepSpeed = cameraConfig.sweepSpeed, range = cameraConfig.range, ...mount }) => {
      const { minAngle, maxAngle } = mount;
      const travelTime = sweepSpeed > 0 ? (maxAngle - minAngle) / sweepSpeed : 0;
      const position = (1 - Math.cos(TAU * phase)) / 2;
      // Keep each authored phase's starting angle and sweep direction.
      const sweepTime = phase <= 0.5 ? position * travelTime :
        travelTime + cameraConfig.sweepDwell + (1 - position) * travelTime;
      const camera = {
        ...mount, sweepSpeed, travelTime, sweepTime, range, angle: minAngle + (maxAngle - minAngle) * position,
        suspicion: 0, latched: false, disabled: false, sparks: 0,
      };
      return camera;
    }),
    panels: panels.map(panel => ({ ...panel, angle: wallFacing[panel.wallSide] ?? panel.angle, sabotaged: false })),
    level: ALARM_LEVEL.QUIET,
    lastKnownPosition: null,
    sabotage: null,
    alarmActive: false,
    alarmTimer: 0,
  };
}

export const facilityAlarmActive = ({ security }) =>
  !!security && (security.alarmActive === true || security.level === ALARM_LEVEL.FACILITY);

export function refreshAlarmTimer(world) {
  const { security } = world;
  if (!security?.alarmActive) return;
  security.alarmTimer = SECURITY.alarmDuration;
}
export function guardVisionHalfArc(world, guard, player) {
  const base = guard?.visionHalfAngle ?? GUARD.visionHalfArc;
  const litBonus = player?.isInShadow === false
    ? Math.min(base * (LIGHTING.litVisionScale - 1), LIGHTING.litVisionMaxBonus) : 0;
  return (base + litBonus) * (facilityAlarmActive(world) ? SECURITY.alarmVisionScale : 1);
}
export const canUseAlarm = (world, panel) =>
  !panel.linkedCameraId && !panel.sabotaged && !facilityAlarmActive(world);

function dispatch(world, guard, point, cause) {
  alertGuard(world, guard, point, 'dispatch', { redirect: true, cause });
}

function pulseCamera(world, camera, lead = world.player, cause = 'camera') {
  rememberPlayerPosition(world, lead);
  noteDetection(world, cause);
  showRipple(world, camera.x, camera.y, cameraConfig.pulseRadius, 'cameraAlert');
  for (const guard of world.guards) {
    if (distance(camera, guard) > cameraConfig.pulseRadius) continue;
    dispatch(world, guard, lead, cause);
  }
  activateFacilityAlarm(world, lead, cause);
  // Record targets after the facility dispatch so a later camera loss can still
  // hand off the last sighting without clobbering a newer guard lead.
  camera.dispatchTargets = new WeakMap();
  for (const guard of world.guards) {
    if (guard.target) camera.dispatchTargets.set(guard, guard.target);
  }
}

function updateCamera(world, camera, dt) {
  if (camera.disabled) {
    camera.sparks = Math.max(0, camera.sparks - dt);
    return;
  }
  advanceSweep(camera, dt);
  const walls = solidObstacles(world);
  const seesPlayer = visionSample(camera, world.player, walls, camera.range, cameraConfig.halfArc);
  const lead = seesPlayer ? { point: world.player, cause: 'camera', player: true } :
    cameraThreat(world, camera, walls);
  if (!lead) {
    const lost = trackPlayerSight(world, camera, false, camera.suspicion > 0 ? camera.latched : null);
    if (lost && camera.dispatchTargets) {
      // Only hand off to guards still following this camera's dispatch, not a newer lead.
      for (const guard of world.guards) {
        if (guard.target && guard.target === camera.dispatchTargets.get(guard)) {
          setGuardTarget(guard, lost, 'dispatch');
          camera.dispatchTargets.set(guard, guard.target);
        }
      }
    }
    camera.suspicion = Math.max(0, camera.suspicion - cameraConfig.suspicionDecay * dt);
    if (camera.suspicion <= 1e-9) {
      camera.latched = false;
      camera.dispatchTargets = null;
    }
    return;
  }
  camera.suspicion = Math.min(1, camera.suspicion + dt / cameraConfig.detectionTime);
  refreshAlarmTimer(world);
  if (camera.suspicion >= 1 - 1e-9) {
    camera.suspicion = 1;
    if (!camera.latched) {
      camera.latched = true;
      pulseCamera(world, camera, lead.point, lead.cause);
    } else {
      rememberPlayerPosition(world, lead.point);
    }
  }
  if (lead.player) trackPlayerSight(world, camera, true, camera.latched);
}

function bodyVisionRange(camera, body) {
  return body.isInShadow ? Math.min(camera.range, GUARD.shadowBodyVisionRange) : camera.range;
}

function cameraThreat(world, camera, walls) {
  if (world.corpseAwareness !== false) {
    for (const body of world.bodies ?? []) {
      if (visionSample(camera, body, walls, bodyVisionRange(camera, body), cameraConfig.halfArc)) {
        return { point: body, cause: 'body', player: false };
      }
    }
  }
  for (const hostage of world.hostages ?? []) {
    if (!hostage.freed || !hostage.following) continue;
    if (visionSample(camera, hostage, walls, bodyVisionRange(camera, hostage), cameraConfig.halfArc)) {
      return { point: hostage, cause: 'camera', player: false };
    }
  }
  return null;
}

function powerDown(camera) {
  camera.disabled = true;
  camera.suspicion = 0;
  camera.latched = false;
  camera.lastPlayerSight = camera.dispatchTargets = null;
}

export function disableCamera(world, camera) {
  if (camera.disabled || camera.shootable === false) return;
  powerDown(camera);
  camera.sparks = cameraConfig.sparkDuration;
  emitSound(world, camera.x, camera.y, cameraConfig.shatterRadius, 'shatter');
}

export function findAlarmRun(world, guard) {
  if (!guard.target) return null;
  const threatDistance = distance(guard, guard.target);
  const obstacles = guardObstacles(world, guard);
  let best = null;
  let bestDistance = Infinity;
  for (const panel of world.security?.panels ?? []) {
    const panelDistance = distance(guard, panel);
    if (!canUseAlarm(world, panel) || panelDistance > panelConfig.dispatchRange ||
        panelDistance >= threatDistance || panelDistance >= bestDistance) continue;
    const approach = {
      x: panel.x + Math.cos(panel.angle) * panelConfig.standOff,
      y: panel.y + Math.sin(panel.angle) * panelConfig.standOff,
    };
    const route = guardRoute(guard, approach, obstacles);
    const end = route.at(-1);
    if (!end || distance(end, approach) > 1e-6) continue;
    best = { panel, route, elapsed: 0 };
    bestDistance = panelDistance;
  }
  return best;
}

function activateFacilityAlarm(world, point, cause) {
  const { security, mission } = world;
  const first = !security.alarmActive;
  security.alarmActive = true;
  security.alarmTimer = SECURITY.alarmDuration;
  security.level = ALARM_LEVEL.FACILITY;
  if (first && mission) mission.metrics.alarms++;
  const lead = security.lastKnownPosition ?? point;
  if (!lead) return;
  for (const responder of world.guards) {
    responder.alarmRun = null;
    dispatch(world, responder, lead, cause);
  }
}

function standDownAlarm(world) {
  const { security } = world;
  security.alarmActive = false;
  security.alarmTimer = 0;
  security.level = ALARM_LEVEL.LOCAL;
  const point = security.lastKnownPosition;
  for (const guard of world.guards) {
    if (guard.seesPlayer || guard.state !== 'ALERT') continue;
    guard.state = 'SUSPICIOUS';
    guard.suspicion = Math.max(GUARD.suspiciousThreshold, 0.7);
    guard.confirmedDetection = false;
    guard.alarmRun = null;
    if (point) setGuardTarget(guard, point, 'dispatch', true);
    world.audio?.playGuardSuspicious();
  }
}

export function triggerFacilityAlarm(world, guard) {
  if (!canUseAlarm(world, guard.alarmRun.panel)) return;
  activateFacilityAlarm(world, securityLead(world, guard), 'alarm');
}

export function raiseFacilityAlarm(world, point, cause = 'alarm') {
  if (!world.security) return;
  activateFacilityAlarm(world, point, cause);
}

function securityLead(world, guard) {
  return world.security.lastKnownPosition ?? guard.target;
}

function inSabotageRange(world, panel) {
  const { player } = world;
  return !panel.sabotaged && !panel.interactionLocked && !player.lunge && distance(player, panel) <= panelConfig.sabotageRange &&
    hasLineOfSight(player.x, player.y, panel.x, panel.y, solidObstacles(world));
}

export function sabotageCandidate(world, accepts) {
  let candidate = null;
  let nearest = Infinity;
  for (const panel of world.security?.panels ?? []) {
    if (accepts && !accepts(panel)) continue;
    if (panel.linkedCameraId
      ? !world.security.cameras.some(camera => camera.id === panel.linkedCameraId && !camera.disabled)
      : !canUseAlarm(world, panel)) continue;
    const gap = distance(world.player, panel);
    if (gap >= nearest || !inSabotageRange(world, panel)) continue;
    candidate = panel;
    nearest = gap;
  }
  return candidate;
}

export function startSabotage(world, panel = sabotageCandidate(world)) {
  if (!panel) return false;
  if (panel.linkedCameraId) {
    powerDown(world.security.cameras.find(camera => camera.id === panel.linkedCameraId));
    panel.sabotaged = true;
    world.audio?.playPanelInteract();
    return true;
  }
  if (world.security.sabotage?.panel !== panel) world.security.sabotage = { panel, elapsed: 0 };
  return true;
}

export function updateSecurity(world, dt) {
  const { security } = world;
  if (!security) return;
  if (security.alarmActive) {
    security.alarmTimer = Math.max(0, security.alarmTimer - dt);
    if (security.alarmTimer <= 1e-9) standDownAlarm(world);
  }
  const { sabotage } = security;
  if (sabotage) {
    if (!canUseAlarm(world, sabotage.panel) || !inSabotageRange(world, sabotage.panel)) {
      security.sabotage = null;
    } else {
      sabotage.elapsed += dt;
      if (sabotage.elapsed >= panelConfig.sabotageTime - 1e-9) {
        sabotage.panel.sabotaged = true;
        security.sabotage = null;
        world.audio?.playPanelInteract();
      }
    }
  }
  updateConcealment(world);
  for (const camera of security.cameras) updateCamera(world, camera, dt);
}

export function drawSecurityCones(ctx, world, isVisible) {
  const { security } = world;
  const walls = solidObstacles(world);
  for (const camera of security.cameras) {
    if (camera.disabled || !isVisible(camera)) continue;
    const color = camera.suspicion >= 1 ? '#fb71853b' : camera.suspicion > 0 ? '#fbbf2433' : '#22d3ee24';
    drawVisionCone(ctx, camera, walls, camera.range, cameraConfig.halfArc, color);
  }
}

function drawProgress(ctx, { x, y }, radius, fraction, color) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#09090bcc';
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, -Math.PI / 2, TAU * clamp(fraction, 0, 1) - Math.PI / 2);
  ctx.stroke();
}

export function drawSecurityDevices(ctx, world, reducedMotion, isVisible, { showPanels = true } = {}) {
  ctx.save();
  for (const camera of world.security.cameras) {
    if (!isVisible(camera)) continue;
    const { x, y, angle, disabled, sparks, suspicion, hitFlashTimer } = camera;
    const flashing = hitFlashTimer > 0;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = flashing ? '#fff' : '#0f172a';
    ctx.fillRect(-9, -6, 18, 12);
    ctx.strokeStyle = flashing ? '#fff' : disabled ? '#71717a' : suspicion >= 1 ? '#fb7185' : '#67e8f9';
    ctx.strokeRect(-8, -5, 16, 10);
    ctx.fillStyle = ctx.strokeStyle;
    if (!disabled && (reducedMotion || suspicion > 0 || (world.mission?.elapsed ?? 0) % 1 < 0.65)) {
      ctx.fillRect(6, -3, 5, 6);
    } else if (disabled && !flashing && sparks > 0) {
      ctx.globalAlpha = sparks / cameraConfig.sparkDuration;
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(6, -1, 3, 2);
    }
    ctx.restore();
    if (suspicion > 0) drawProgress(ctx, camera, 13, suspicion, suspicion >= 1 ? '#fb7185' : '#fde047');
  }
  for (const panel of showPanels ? world.security.panels : []) {
    if (!isVisible(panel)) continue;
    ctx.save();
    ctx.translate(panel.x, panel.y);
    ctx.rotate(panel.angle);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(-4, -10, 8, 20);
    ctx.strokeStyle = panel.sabotaged ? '#71717a' :
      panel.linkedCameraId ? '#67e8f9' : facilityAlarmActive(world) ? '#fb7185' : '#fbbf24';
    ctx.strokeRect(-4, -10, 8, 20);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillRect(-1, -3, 3, 6);
    ctx.restore();
  }
  for (const guard of world.guards) {
    const { alarmRun } = guard;
    if (alarmRun && !alarmRun.route.length && canUseAlarm(world, alarmRun.panel) &&
        isVisible(guard) && isVisible(alarmRun.panel)) {
      drawProgress(ctx, alarmRun.panel, 16, alarmRun.elapsed / panelConfig.activationTime, '#fb7185');
    }
  }
  const { sabotage } = world.security;
  if (sabotage && isVisible(sabotage.panel)) {
    drawProgress(ctx, sabotage.panel, 21, sabotage.elapsed / panelConfig.sabotageTime, '#67e8f9');
  }
  ctx.restore();
}
