export const FACING_RING_SEGMENTS = 64;
export const FACING_RING_THICKNESS = 0.08;

const idle = { outline: 0.66, fill: 0.14 };
const lock = { outline: 0.90, fill: 0.24 };

export const facingRingStyle = locked => locked ? lock : idle;
export const facingRingRadius = player => player.radius + 3;

// Keep most of the outline circular. Only the sector around local +x
// tapers into a point; both renderers rotate that point with player.angle.
export function facingRingTip(angle) {
  return 0.28 * Math.max(0, 1 - Math.abs(angle) / 0.60) ** 1.65;
}
