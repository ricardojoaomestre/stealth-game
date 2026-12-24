import { CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { AIM, BODY_DRAG, CQC, GUARD, JUICE, SOUND } from '../config.js';
import { TAU } from '../core/math.js';
import { drawVisionCone } from '../core/vision.js';
import { isSoundPulse } from '../systems/acoustics.js';
import { coinTrajectory } from '../systems/distractions.js';
import { canTakedown } from '../systems/guardAI.js';
import { drawLkpGhost } from '../systems/juiceSystem.js';
import { guardDetectionRange, drawLightFixtures, lightSwitchCandidate } from '../systems/lightingSystem.js';
import { missionEnded } from '../systems/missionSystem.js';
import { isLocked } from '../systems/playerSystem.js';
import { drawSecurityCones, drawSecurityDevices, guardVisionHalfArc, sabotageCandidate } from '../systems/securitySystem.js';
import { drawTutorialMarker } from '../systems/tutorialSystem.js';
import { drawPeekSightline } from '../systems/visibilitySystem.js';
import { placeOnGround, UNIT } from './tacticalCamera.js';

const minimum = (points, axis) => Math.min(...points.map(point => point[axis]));
const maximum = (points, axis) => Math.max(...points.map(point => point[axis]));
const ring = (ctx, x, y, radius, start = 0, end = TAU) => {
  ctx.beginPath();
  ctx.arc(x, y, radius, start, end);
  ctx.stroke();
};
const guardVision = {
  PATROL: ['#9dc8f32b', '#a8d7feae'],
  SUSPICIOUS: ['#facc1440', '#ffe28be0'],
  ALERT: ['#ef444450', '#ff8594ed'],
};

function drawInteractionArc(ctx, control, player, color, pulse, contains) {
  if (!control || !contains(control)) return;
  const { x, y } = control;
  const approach = Math.atan2(player.y - y, player.x - x);
  ctx.save();
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.globalAlpha = pulse;
  ctx.strokeStyle = color;
  ring(ctx, x, y, 16, approach - 1.05, approach + 1.05);
  ctx.restore();
}

function traceChevron(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.7, -r * 0.8);
  ctx.lineTo(-r * 0.4, 0);
  ctx.lineTo(-r * 0.7, r * 0.8);
  ctx.closePath();
}

function drawObjectives(ctx, world, contains, reducedMotion) {
  const { mission, tutorial } = world;
  if (tutorial && !tutorial.extractionReady) return;
  const { x, y, radius } = mission.extraction;
  const unlocked = mission.completed.size === mission.objectives.length;
  ctx.fillStyle = unlocked ? '#153729b3' : '#171d29b3';
  ctx.fillRect(x - radius * 0.75, y - radius * 0.45, radius * 1.5, radius * 0.9);
  ctx.fillStyle = unlocked ? '#86efac' : '#566171';
  for (const edge of [-radius * 0.75, radius * 0.75 - 3]) ctx.fillRect(x + edge, y - radius * 0.45, 3, radius * 0.9);
  if (unlocked && !reducedMotion) {
    ctx.globalAlpha = 0.25 + 0.15 * Math.sin(mission.elapsed * TAU / 1.25);
    ctx.fillRect(x - radius * 0.75 + 3, y - radius * 0.45 + 3, radius * 1.5 - 6, 3);
    ctx.globalAlpha = 1;
  }
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(unlocked ? 'EXTRACT' : 'LOCKED', x, y);
  for (const point of mission.objectives) {
    if (point.completed || point.requires.some(id => !mission.completed.has(id))) continue;
    if (point.desk && !contains(point)) continue;
    const color = point.desk && point.type !== 'INTEL' ? '#80ebe0' : '#7dd3fc';
    const label = { HACK: 'HACK', SABOTAGE: 'HACK', DOOR: 'ACCESS', KEYCARD: 'KEYCARD' }[point.type] ?? 'INTEL';
    const { x, y, radius, progress, holdTime } = point;
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = reducedMotion ? 0.5 : 0.34 + 0.28 * (0.5 + 0.5 * Math.sin(world.mission.elapsed * 2.5));
    if (!point.desk) ring(ctx, x, y, radius);
    ctx.globalAlpha = 1;
    if (progress > 0) {
      ctx.lineWidth = 3;
      ring(ctx, x, y, radius, -Math.PI / 2, TAU * Math.min(progress / holdTime, 1) - Math.PI / 2);
    }
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + 22);
  }
}

function drawGuardStatus(ctx, guard, stunned) {
  const alert = guard.state === 'ALERT', suspicious = guard.state === 'SUSPICIOUS';
  if (stunned || (!alert && guard.suspicion <= 0)) return;
  const { x, y } = guard;
  ctx.fillStyle = alert ? '#f87171' : '#fde047';
  if (alert || suspicious) {
    ctx.strokeStyle = '#18181b';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeText(alert ? '!' : '?', x, y - GUARD.radius - 6);
    ctx.fillText(alert ? '!' : '?', x, y - GUARD.radius - 6);
  }
  if (!alert) ctx.fillRect(x - 8, y - GUARD.radius - 2, 16 * guard.suspicion, 2);
}

function drawLock(ctx, target, player) {
  const locked = isLocked(player);
  const r = 44 - player.focus * 24;
  ctx.strokeStyle = locked ? '#4ade80' : '#fbbf24';
  ctx.lineWidth = locked ? 2.5 : 1.5;
  ctx.beginPath();
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const { x, y } = target;
    ctx.moveTo(x + sx * r * 0.62, y + sy * r);
    ctx.lineTo(x + sx * r, y + sy * r);
    ctx.lineTo(x + sx * r, y + sy * r * 0.62);
  }
  ctx.stroke();
}

export function createTacticalOverlay(document, mobile) {
  const canvas = document.createElement('canvas');
  canvas.width = mobile ? 768 : 1024;
  canvas.height = mobile ? 512 : 768;
  const ctx = canvas.getContext('2d');
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = LinearFilter;
  const plane = new PlaneGeometry();
  const mesh = new Mesh(plane, new MeshBasicMaterial({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;

  function draw(world, options, view, viewport) {
    const { walls, sight, contains, origin, aiming, aim, training, reducedMotion } = options;
    const { player, guards, bodies, mission, cqcCandidate, juice } = world;
    const corners = [
      view.unprojectGround(0, 0), view.unprojectGround(viewport.width, 0),
      view.unprojectGround(0, viewport.height), view.unprojectGround(viewport.width, viewport.height),
    ];
    const left = minimum(corners, 'x'), right = maximum(corners, 'x');
    const top = minimum(corners, 'y'), bottom = maximum(corners, 'y');
    const width = right - left, height = bottom - top;
    placeOnGround(mesh, { x: left + width / 2, y: top + height / 2 }, 0.018);
    mesh.scale.set(width * UNIT, height * UNIT, 1);
    const sx = canvas.width / width, sy = canvas.height / height;
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(sx, 0, 0, sy, -left * sx, -top * sy);
    ctx.save();
    ctx.clip(sight);
    drawSecurityCones(ctx, world, contains);
    for (const guard of guards) {
      if (!contains(guard)) continue;
      const stunned = guard.stun > 0 || guard.koTimer > 0 || player.lunge?.guard === guard;
      if (!stunned) {
        const [fill, outline] = guardVision[guard.state] ?? guardVision.PATROL;
        drawVisionCone(ctx, guard, walls, guardDetectionRange(guard, player),
          guardVisionHalfArc(world, guard, player), fill, outline);
      }
      if (canTakedown(guard) && player.lunge?.guard !== guard) {
        drawVisionCone(ctx, { ...guard, angle: guard.angle + Math.PI }, walls, CQC.reach, CQC.halfArc,
          guard === cqcCandidate ? '#38bdf855' : '#38bdf824');
      }
      drawGuardStatus(ctx, guard, stunned);
    }
    for (const wave of world.ripples) {
      if (!contains(wave)) continue;
      const pulse = isSoundPulse(wave);
      ctx.strokeStyle = wave.color;
      ctx.globalAlpha = (pulse ? 0.7 : 0.8) * (1 - wave.radius / wave.maxRadius);
      ctx.lineWidth = pulse ? SOUND.pulseWidth : 2;
      ctx.setLineDash(pulse ? [SOUND.pulseDash, SOUND.pulseGap] : []);
      ring(ctx, wave.x, wave.y, wave.radius);
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    for (const body of bodies) {
      const mark = body.dragMark;
      if (!mark || !contains(body)) continue;
      ctx.save();
      ctx.translate(mark.x, mark.y);
      ctx.rotate(mark.angle);
      ctx.globalAlpha = 0.6 * mark.life / BODY_DRAG.markDuration;
      ctx.fillStyle = '#59677b';
      for (const offset of [-4, 4]) ctx.fillRect(-26, offset, 18, 2);
      ctx.restore();
    }
    for (const hostage of world.hostages ?? []) {
      if (!hostage?.following || !contains(hostage)) continue;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2;
      ring(ctx, hostage.x, hostage.y, (hostage.radius ?? 14) + 5);
    }
    const vip = world.vip;
    if (vip && vip.state !== 'dead' && Number.isFinite(vip.x) && Number.isFinite(vip.y) && contains(vip)) {
      ctx.strokeStyle = '#f5d76e';
      ctx.lineWidth = 2.2;
      const r = (vip.radius ?? 16) + 6;
      ctx.beginPath();
      ctx.moveTo(vip.x, vip.y - r);
      ctx.lineTo(vip.x + r, vip.y);
      ctx.lineTo(vip.x, vip.y + r);
      ctx.lineTo(vip.x - r, vip.y);
      ctx.closePath();
      ctx.stroke();
    }
    if (!reducedMotion) {
      ctx.fillStyle = '#b7c1ce';
      for (const pip of juice.dust) {
        if (!contains(pip)) continue;
        ctx.globalAlpha = 0.24 * pip.life / JUICE.dust.duration;
        ctx.fillRect(pip.x - 1, pip.y - 1, 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    if (aiming && !cqcCandidate && !player.lunge) {
      const arc = AIM.coneMin + AIM.coneUnfocused * (1 - player.focus) + player.bloom;
      drawVisionCone(ctx, player, walls, AIM.coneRange, arc, isLocked(player) ? '#4ade801b' : '#38bdf815');
      const target = world.aimTarget;
      if (target && contains(target) && !target.disabled && !target.destroyed &&
          (guards.includes(target) || world.security.cameras.includes(target) || world.targets.includes(target))) {
        drawLock(ctx, target, player);
      }
    }
    if (!missionEnded(mission)) {
      const points = coinTrajectory(world, aim, view);
      if (points.length) {
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
        ctx.strokeStyle = '#fde68a77';
        ctx.lineWidth = 2;
        ctx.setLineDash([1, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    drawSecurityDevices(ctx, world, reducedMotion, contains, { showPanels: false });
    drawLightFixtures(ctx, world, contains, reducedMotion, { showSwitches: false });
    if (!missionEnded(mission)) {
      const panel = sabotageCandidate(world);
      const pulse = reducedMotion ? 0.8 : 0.66 + 0.2 * Math.sin(mission.elapsed * TAU / 1.25);
      drawInteractionArc(ctx, panel, player, panel?.linkedCameraId ? '#68e8ff' : '#ffc15c', pulse, contains);
      drawInteractionArc(ctx, lightSwitchCandidate(world), player, '#ffe6bc', pulse, contains);
    }
    ctx.restore();
    drawObjectives(ctx, world, contains, reducedMotion);
    drawLkpGhost(ctx, juice.lkpGhost, player.radius, traceChevron, reducedMotion);
    if (training) drawTutorialMarker(ctx, training);
    drawPeekSightline(ctx, player, origin);
    map.needsUpdate = true;
  }

  return { mesh, draw };
}
