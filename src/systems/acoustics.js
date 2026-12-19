import { MOVEMENT, SOUND } from '../config.js';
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
  door: '#fbbf24',
  cameraAlert: '#fb7185',
};

export function showRipple(world, x, y, maxRadius, kind) {
  world.ripples.push({ x, y, maxRadius, radius: SOUND.rippleStart, color: COLORS[kind] });
}

export function emitSound(world, x, y, maxRadius, kind) {
  showRipple(world, x, y, maxRadius, kind);
  const [edge, center] = SOUND.suspicion[kind];
  const point = { x, y };
  let heard = false;
  // Hearing uses the full radius at emission; the wave shows that radius diegetically.
  for (const guard of world.guards) {
    if (!isGuardActive(guard, world.player)) continue;
    const distance = Math.hypot(guard.x - x, guard.y - y);
    if (distance > maxRadius) continue;
    heard = true;
    if (kind === 'step' && guard.trainingRole === 'noise-monitor' && world.tutorial?.step === 0) {
      world.tutorial.heardStep = true;
    }
    const gain = center + (edge - center) * distance / maxRadius;
    // Breaking a camera draws an investigation; it is not itself a confirmed threat.
    const increase = kind === 'shatter' ? Math.max(0, gain - guard.suspicion) : gain;
    if (increase > 0) addSuspicion(guard, point, kind, increase);
  }
  if (heard && kind === 'loud') rememberPlayerPosition(world, point);
}

export const isFootstepLoud = player => !player.lunge && player.speed > SOUND.stepThreshold;

export function updateFootsteps(world, dt) {
  const { player } = world;
  if (!isFootstepLoud(player)) {
    player.stepTimer = 0;
    return;
  }
  player.stepTimer -= dt * player.speed / SOUND.stepReferenceSpeed;
  if (player.stepTimer > 0) return;
  player.stepTimer += SOUND.stepInterval;
  const loudness = clamp((player.speed - SOUND.stepThreshold) / (MOVEMENT.maxRunSpeed - SOUND.stepThreshold), 0, 1);
  const radius = SOUND.stepMin + (SOUND.stepMax - SOUND.stepMin) * loudness;
  emitSound(world, player.x, player.y, radius, 'step');
}

export function updateRipples(ripples, dt) {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const wave = ripples[i];
    wave.radius += (wave.maxRadius - wave.radius) * damp(SOUND.rippleEase, dt) + SOUND.rippleMinSpeed * dt;
    if (wave.radius >= wave.maxRadius) ripples.splice(i, 1);
  }
}
