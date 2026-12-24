import { MOVEMENT, SECURITY, SOUND } from '../config.js';
import { clamp, damp } from '../core/math.js';
import { addSuspicion, isGuardActive, rememberPlayerPosition } from './guardAwareness.js';

const COLORS = {
  step: '#facc15',
  scuffle: '#7dd3fc',
  dry: '#fbbf24',
  reload: '#cbd5e1',
  impact: '#fca5a5',
  coin: '#fde68a',
  shout: '#ef4444',
  suppressed: '#38bdf8',
  loud: '#ef4444',
  shatter: '#93c5fd',
  glass: '#fde7b3',
  door: '#fbbf24',
  cameraAlert: '#fb7185',
};

export function showRipple(world, x, y, maxRadius, kind) {
  world.ripples.push({ x, y, maxRadius, radius: SOUND.rippleStart, color: COLORS[kind], kind });
}

export const isSoundPulse = wave => wave?.kind === 'step';

const ALARM_DISTURBANCE = new Set(['loud', 'step', 'shout', 'suppressed', 'door', 'shatter', 'glass']);

export function emitSound(world, x, y, maxRadius, kind) {
  showRipple(world, x, y, maxRadius, kind);
  if (ALARM_DISTURBANCE.has(kind) && world.security?.alarmActive) {
    world.security.alarmTimer = SECURITY.alarmDuration;
  }
  const [edge, center] = SOUND.suspicion[kind];
  const point = { x, y };
  let heard = false;
  // Hearing uses the full radius at emission; the wave shows that radius diegetically.
  for (const guard of world.guards) {
    if (!isGuardActive(guard, world.player)) continue;
    const distance = Math.hypot(guard.x - x, guard.y - y);
    if (distance > maxRadius) continue;
    heard = true;
    const gain = center + (edge - center) * distance / maxRadius;
    // Broken fixtures draw an investigation without confirming a threat on their own.
    const debris = kind === 'shatter' || kind === 'glass';
    const increase = debris ? Math.max(0, gain - guard.suspicion) : gain;
    // A bulb breaking can redirect a guard who already heard the suppressed shot.
    if (increase > 0 || kind === 'glass') addSuspicion(world, guard, point, kind, increase);
  }
  if (heard && kind === 'loud') rememberPlayerPosition(world, point);
}

export const isFootstepLoud = player => !player.lunge && !player.draggedBody && player.speed > SOUND.stepThreshold;

export function footstepRadius(player) {
  if (!isFootstepLoud(player)) return 0;
  const loudness = clamp((player.speed - SOUND.stepThreshold) / (MOVEMENT.maxRunSpeed - SOUND.stepThreshold), 0, 1);
  return SOUND.stepMin + (SOUND.stepMax - SOUND.stepMin) * loudness;
}

export function updateFootsteps(world, dt) {
  const { player } = world;
  const radius = footstepRadius(player);
  if (!radius) {
    player.stepTimer = 0;
    return;
  }
  player.stepTimer -= dt * player.speed / SOUND.stepReferenceSpeed;
  if (player.stepTimer > 0) return;
  player.stepTimer += SOUND.stepInterval;
  emitSound(world, player.x, player.y, radius, 'step');
  world.audio?.playFootstep(true);
}

export function updateRipples(ripples, dt) {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const wave = ripples[i];
    wave.radius += (wave.maxRadius - wave.radius) * damp(SOUND.rippleEase, dt) + SOUND.rippleMinSpeed * dt;
    if (wave.radius >= wave.maxRadius) ripples.splice(i, 1);
  }
}
