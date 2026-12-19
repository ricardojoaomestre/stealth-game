import { hasLineOfSight, TAU } from '../core/math.js';
import { hasAlertSight } from './guardAwareness.js';

const INTEL_RADIUS = 40;
const HOLD_SECONDS = 1.5;
const SETTLED_SPEED = 15;
const CAPTURE_SECONDS = 2;
const EPSILON = 1e-9;

export function createMission(intel, extraction) {
  return {
    phase: 'INTEL',
    intel: { ...intel, radius: INTEL_RADIUS },
    extraction: { ...extraction },
    holdTime: 0,
    exposure: 0,
    elapsed: 0,
    metrics: { detections: 0, kills: 0, shotsFired: 0, takedowns: 0 },
  };
}

export const missionEnded = mission => mission.phase === 'COMPLETE' || mission.phase === 'COMPROMISED';

export function stealthRating({ detections, kills }) {
  return detections > 0 ? 'OPERATIVE' : kills > 0 ? 'SHADOW' : 'GHOST';
}

function isInside(player, point, walls) {
  return Math.hypot(player.x - point.x, player.y - point.y) <= point.radius &&
    hasLineOfSight(player.x, player.y, point.x, point.y, walls);
}

export function updateMission({ mission, player, guards, walls }, dt, moving = false) {
  if (missionEnded(mission)) return;
  mission.elapsed += dt;
  const exposed = guards.some(hasAlertSight);
  mission.exposure = exposed ? mission.exposure + dt : 0;
  if (mission.exposure >= CAPTURE_SECONDS - EPSILON) {
    mission.phase = 'COMPROMISED';
    return;
  }

  if (mission.phase === 'INTEL') {
    const holding = !moving && !player.lunge && player.speed <= SETTLED_SPEED && isInside(player, mission.intel, walls);
    mission.holdTime = holding ? mission.holdTime + dt : 0;
    if (mission.holdTime >= HOLD_SECONDS - EPSILON) {
      mission.holdTime = HOLD_SECONDS;
      mission.phase = 'EXTRACT';
    }
  } else if (isInside(player, mission.extraction, walls)) {
    mission.phase = 'COMPLETE';
  }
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

export function drawMission(ctx, mission, reducedMotion) {
  const { phase, intel, extraction, holdTime, elapsed } = mission;
  const unlocked = holdTime >= HOLD_SECONDS;
  ctx.save();
  drawMarker(ctx, extraction, unlocked ? 'EXTRACT' : 'LOCKED', unlocked ? '#86efac' : '#a1a1aa', 0);
  if (phase === 'EXTRACT' && !reducedMotion) {
    const cycle = elapsed % 1.25 / 1.25;
    ctx.beginPath();
    ctx.arc(extraction.x, extraction.y, extraction.radius + 3 + 14 * cycle, 0, TAU);
    ctx.globalAlpha = 0.65 * (1 - cycle);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (!unlocked) {
    drawMarker(ctx, intel, 'INTEL', '#7dd3fc', holdTime / HOLD_SECONDS);
  }
  ctx.restore();
}

export function drawMissionBearing(ctx, { mission, player }, view, { width, height }) {
  if (missionEnded(mission)) return;
  const extracting = mission.phase === 'EXTRACT';
  const target = extracting ? mission.extraction : mission.intel;
  const tx = target.x - view.x;
  const ty = target.y - view.y;
  if (tx >= 0 && tx <= width && ty >= 0 && ty <= height) return;

  const angle = Math.atan2(target.y - player.y, target.x - player.x);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const horizontal = Math.max(0, width / 2 - 30);
  const top = Math.min(115, height / 3);
  const vertical = Math.max(0, (height - top - 48) / 2);
  const offset = Math.min(horizontal / Math.max(Math.abs(dx), EPSILON), vertical / Math.max(Math.abs(dy), EPSILON));
  ctx.save();
  ctx.translate(width / 2 + dx * offset, top + vertical + dy * offset);
  ctx.fillStyle = extracting ? '#86efac' : '#7dd3fc';
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-6, -6);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
