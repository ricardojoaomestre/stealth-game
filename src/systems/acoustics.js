import { GUARD, MOVEMENT, SOUND } from '../config.js';
import { clamp, damp } from '../core/math.js';
import { investigateDistraction, isUnalerted } from './guardAI.js';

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
};

export function emitSound(world, x, y, maxRadius, kind) {
  world.ripples.push({ x, y, maxRadius, radius: SOUND.rippleStart, color: COLORS[kind] });
  // Hearing uses the full radius at emission; the wave shows that radius diegetically.
  for (const guard of world.guards) {
    if (guard.stun > 0 || guard.state === 'SPOTTED' || guard.state === 'ALERT' ||
        world.player.lunge?.guard === guard) continue;
    if (Math.hypot(guard.x - x, guard.y - y) > maxRadius) continue;
    if (kind === 'coin') {
      if (isUnalerted(guard)) investigateDistraction(guard, x, y, world.walls);
      continue;
    }
    guard.distraction = null;
    guard.pace = 0;
    guard.alert = 1;
    guard.state = 'INVESTIGATE';
    guard.investigate = GUARD.investigateDuration;
    guard.targetX = x;
    guard.targetY = y;
  }
}

export function createCoinAudio() {
  let context;
  return {
    unlock() {
      const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AudioContext) return;
      context ??= new AudioContext();
      if (context.state !== 'running') context.resume().catch(() => {});
    },
    clink() {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      for (const [frequency, volume, decay] of [[2370, 0.075, 0.13], [4150, 0.04, 0.07]]) {
        const partial = context.createOscillator();
        const gain = context.createGain();
        partial.frequency.value = frequency;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(volume, now + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.001, now + decay);
        partial.connect(gain);
        gain.connect(context.destination);
        partial.onended = () => { partial.disconnect(); gain.disconnect(); };
        partial.start(now);
        partial.stop(now + decay);
      }
    },
  };
}

export function updateFootsteps(world, dt) {
  const { player } = world;
  const { silentWalkCap, maxRunSpeed } = MOVEMENT;
  if (player.speed <= silentWalkCap || player.lunge) {
    player.stepTimer = 0;
    return;
  }
  player.stepTimer -= dt * player.speed / SOUND.stepReferenceSpeed;
  if (player.stepTimer > 0) return;
  player.stepTimer += SOUND.stepInterval;
  const loudness = clamp((player.speed - silentWalkCap) / (maxRunSpeed - silentWalkCap), 0, 1);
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
