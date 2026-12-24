import { OBJECTIVE_DESK } from '../config.js';
import { worldToScreen } from '../core/camera.js';
import { hasLineOfSight, TAU } from '../core/math.js';
import { solidObstacles } from './doorSystem.js';
import { hasAlertSight } from './guardAwareness.js';

const OBJECTIVE_RADIUS = 40;
const SETTLED_SPEED = 15;
const CAPTURE_SECONDS = 2;
const EPSILON = 1e-9;
const FAILURE_REASONS = {
  guard: 'Spotted by Guard',
  camera: 'Caught by Security Camera',
  body: 'Downed Body Discovered',
  alarm: 'Facility Alarm Triggered',
  vip: 'VIP Escaped',
};

export const isDeskObjective = ({ type }) => type === 'HACK' || type === 'SABOTAGE' || type === 'INTEL';
const isHack = ({ type }) => type === 'HACK' || type === 'SABOTAGE';

export function createMission(objectives, extraction, extras = {}) {
  const { width: w, depth: h, reach } = OBJECTIVE_DESK;
  const points = objectives.map(({ requires = [], ...spec }) => {
    const desk = isDeskObjective(spec) ? { x: spec.x - w / 2, y: spec.y - h / 2, w, h } : null;
    return { ...spec, requires: [...requires], desk, radius: desk ? reach : OBJECTIVE_RADIUS, progress: 0, completed: false };
  });
  return {
    phase: objectives.length ? 'OBJECTIVES' : 'EXTRACT',
    objectives: points,
    deskColliders: points.flatMap(point => point.desk ? [point.desk] : []),
    completed: new Set(),
    extraction: { ...extraction },
    exposure: 0,
    exposureCause: null,
    firstDetectionCause: null,
    failureReason: null,
    interactionTarget: null,
    elapsed: 0,
    metrics: { detections: 0, kills: 0, shotsFired: 0, takedowns: 0, alarms: 0 },
    requireUnarmedExtract: extras.requireUnarmedExtract === true,
  };
}

export const missionEnded = mission => mission.phase === 'COMPLETE' || mission.phase === 'COMPROMISED';

export function compromiseMission(mission, cause) {
  mission.phase = 'COMPROMISED';
  mission.failureReason = FAILURE_REASONS[cause] ?? FAILURE_REASONS.guard;
}

export function tacticalBreakdown({ phase, failureReason, metrics }) {
  if (phase !== 'COMPLETE') return failureReason ?? 'Mission failed';
  const { detections, shotsFired, alarms } = metrics;
  if (!alarms && !detections && !shotsFired) return 'Ghost Run — Zero Detections & Zero Shots';
  if (!alarms) return 'Clean Infiltration — Zero Alarms';
  return 'Extraction Secured — Escaped a Facility Alarm';
}

export function stealthRating({ detections, kills, alarms }) {
  return detections > 0 || alarms > 0 ? 'OPERATIVE' : kills > 0 ? 'SHADOW' : 'GHOST';
}

export const isObjectiveAvailable = (mission, objective) =>
  !objective.completed && objective.requires.every(id => mission.completed.has(id));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const objectiveColor = objective => isHack(objective) ? '#fde68a' : '#7dd3fc';
const actionObjective = objective =>
  objective.type === 'DOOR' || objective.type === 'KEYCARD' ||
  objective.type === 'RESCUE' || objective.type === 'ELIMINATE';

function nearestObjective(mission, player, accepts = () => true) {
  let nearest = null;
  for (const objective of mission.objectives) {
    if (isObjectiveAvailable(mission, objective) && accepts(objective) &&
        (!nearest || distance(player, objective) < distance(player, nearest))) nearest = objective;
  }
  return nearest;
}

export const currentObjective = ({ mission, player }) => nearestObjective(mission, player);

function isInside(player, point, walls) {
  return distance(player, point) <= point.radius &&
    hasLineOfSight(player.x, player.y, point.x, point.y, walls);
}

export function objectiveInReach(world, type, accepts) {
  const { mission, player } = world;
  if (mission.phase !== 'OBJECTIVES' || player.lunge) return null;
  const walls = solidObstacles(world);
  return nearestObjective(mission, player, point => !actionObjective(point) &&
    (!type || point.type === type || ((type === 'SABOTAGE' || type === 'HACK') && isHack(point))) &&
    (!accepts || accepts(point)) && isInside(player, point, walls));
}

export function startObjectiveInteraction(world, moving, type, target = !moving && objectiveInReach(world, type)) {
  if (moving || !target) return false;
  // An explicit interaction settles residual drift; the same timed hold then
  // runs as when the player simply stops in reach.
  const { player } = world;
  player.vx = player.vy = player.speed = 0;
  world.mission.interactionTarget = target;
  return true;
}

export function updateMission(world, dt, moving = false) {
  const { mission, player, guards, walls } = world;
  if (missionEnded(mission)) return;
  mission.elapsed += dt;
  const spotter = guards.find(hasAlertSight);
  if (spotter) {
    // Attribute capture to the lead that began this uninterrupted exposure.
    mission.exposureCause ??= spotter.alertCause ?? 'guard';
    mission.exposure += dt;
  } else {
    mission.exposure = 0;
    mission.exposureCause = null;
  }
  if (mission.exposure >= CAPTURE_SECONDS - EPSILON) {
    compromiseMission(mission, mission.exposureCause);
    return;
  }

  if (mission.phase === 'OBJECTIVES') {
    function complete(target) {
      target.completed = true;
      mission.completed.add(target.id);
      for (let i = walls.length - 1; i >= 0; i--) {
        if (walls[i].opensAfter === target.id) walls.splice(i, 1);
      }
      for (const door of world.doors ?? []) {
        if (door.opensAfter === target.id) door.locked = false;
      }
      if (mission.completed.size === mission.objectives.length) mission.phase = 'EXTRACT';
    }

    for (const objective of mission.objectives) {
      if (!isObjectiveAvailable(mission, objective)) continue;
      if (objective.type === 'DOOR' && world.doors?.some(door => door.id === objective.doorId && door.playerOpened) ||
          objective.type === 'KEYCARD' && player.keycards?.has(objective.keyColor) ||
          objective.type === 'RESCUE' && world.hostages?.some(hostage => hostage.id === objective.hostageId && hostage.freed) ||
          objective.type === 'ELIMINATE' && world.vip?.id === objective.vipId && world.vip.state === 'dead') {
        complete(objective);
      }
    }
    const settled = !moving && !player.lunge && player.speed <= SETTLED_SPEED;
    const requested = mission.interactionTarget;
    if (requested && (!settled || !isObjectiveAvailable(mission, requested) ||
        !isInside(player, requested, solidObstacles(world)))) mission.interactionTarget = null;
    const target = settled && (mission.interactionTarget ?? objectiveInReach(world));
    for (const objective of mission.objectives) {
      if (!objective.completed && objective !== target) objective.progress = 0;
    }
    if (target) {
      target.progress += dt;
      if (target.progress >= target.holdTime - EPSILON) {
        target.progress = target.holdTime;
        complete(target);
        mission.interactionTarget = null;
        if (isHack(target)) world.audio?.playPanelInteract();
      }
    }
  } else if ((!world.tutorial || world.tutorial.extractionReady) && canExtract(world)) {
    mission.phase = 'COMPLETE';
  }
}

function canExtract(world) {
  const { mission, player } = world;
  const walls = solidObstacles(world);
  if (!isInside(player, mission.extraction, walls)) return false;
  if (mission.requireUnarmedExtract && player.armed !== false) return false;
  for (const hostage of world.hostages ?? []) {
    if (hostage.freed && !isInside(hostage, mission.extraction, walls)) return false;
  }
  return true;
}

function drawMarker(ctx, { x, y, radius }, label, color, progress) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (progress > 0) {
    ctx.beginPath();
    ctx.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y);
}

function drawIntel(ctx, { x, y, progress, holdTime }, color) {
  ctx.fillStyle = '#09121e';
  ctx.fillRect(x - 6, y - 12, 12, 5);
  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.fillRect(x - 17, y - 8, 34, 18);
  ctx.restore();
  ctx.fillStyle = '#172d40';
  ctx.fillRect(x - 15, y - 6, 30, 14);
  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(x - 10, y - 3, 14, 3);
  ctx.fillStyle = '#67e8f9';
  ctx.fillRect(x + 8, y - 3, 3, 3);
  ctx.fillStyle = '#42647b';
  ctx.fillRect(x - 10, y + 3, 21, 2);
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = color;
  ctx.fillText('INTEL', x, y - 14);
  if (progress > 0) {
    ctx.fillStyle = '#172d40';
    ctx.fillRect(x - 20, y + 14, 40, 4);
    ctx.fillStyle = color;
    ctx.fillRect(x - 20, y + 14, 40 * Math.min(1, progress / holdTime), 4);
  }
}

function drawExtraction(ctx, { x, y, radius }, unlocked, elapsed, reducedMotion) {
  const width = radius * 1.5, height = radius * 0.9;
  const left = x - width / 2, top = y - height / 2;
  ctx.fillStyle = unlocked ? '#153729b3' : '#171d29b3';
  ctx.fillRect(left, top, width, height);
  ctx.fillStyle = unlocked ? '#86efac' : '#566171';
  ctx.fillRect(left, top, 3, height);
  ctx.fillRect(left + width - 3, top, 3, height);
  if (unlocked && !reducedMotion) {
    ctx.globalAlpha = 0.25 + 0.15 * Math.sin(elapsed * TAU / 1.25);
    ctx.fillRect(left + 3, top + height - 3, width - 6, 3);
    ctx.globalAlpha = 1;
  }
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(unlocked ? 'EXTRACT' : 'LOCKED', x, y);
}

export function drawMission(ctx, mission, reducedMotion, visible) {
  const { objectives, completed, extraction, elapsed } = mission;
  const unlocked = completed.size === objectives.length;
  ctx.save();
  drawExtraction(ctx, extraction, unlocked, elapsed, reducedMotion);
  for (const objective of objectives) {
    if (objective.desk) {
      if (!visible(objective)) continue;
      const { x, y, w, h } = objective.desk;
      ctx.fillStyle = '#172d40';
      ctx.strokeStyle = '#42647b';
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
    if (!isObjectiveAvailable(mission, objective)) continue;
    if (objective.type === 'INTEL') {
      drawIntel(ctx, objective, objectiveColor(objective));
      continue;
    }
    const label = {
      HACK: 'HACK', SABOTAGE: 'HACK', DOOR: 'ACCESS', KEYCARD: 'KEYCARD', RESCUE: 'RESCUE', ELIMINATE: 'VIP',
    }[objective.type] ?? 'INTEL';
    drawMarker(ctx, objective, label, objectiveColor(objective), actionObjective(objective) ? 0 :
      objective.progress / objective.holdTime);
  }
  ctx.restore();
}

export function drawMissionBearing(ctx, world, view, { width, height }, hudHeight, visible) {
  const { mission, player } = world;
  if (missionEnded(mission) || (world.tutorial && !world.tutorial.extractionReady)) return;
  const extracting = mission.phase === 'EXTRACT';
  const target = extracting ? mission.extraction : currentObjective(world);
  if (!target) return;
  const { x: tx, y: ty } = worldToScreen(target, view);
  if (tx >= 0 && tx <= width && ty >= 0 && ty <= height && (target.type !== 'INTEL' || visible(target))) return;

  const angle = Math.atan2(target.y - player.y, target.x - player.x);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const horizontal = Math.max(0, width / 2 - 30);
  const top = hudHeight + 10;
  const vertical = (height / 2 - 10 - top) / 2;
  if (vertical < 0) return;
  const offset = Math.min(horizontal / Math.max(Math.abs(dx), EPSILON), vertical / Math.max(Math.abs(dy), EPSILON));
  ctx.save();
  ctx.translate(width / 2 + dx * offset, top + vertical + dy * offset);
  ctx.fillStyle = extracting ? '#86efac' : objectiveColor(target);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-6, -6);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
