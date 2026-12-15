import { DISTRACTION, MOVEMENT, WEAPON } from '../config.js';
import { createCamera } from '../core/camera.js';

const SPAWN = { x: 300, y: 350 };
const WALLS = [
  { x: 450, y: 180, w: 40, h: 260 },
  { x: 450, y: 520, w: 260, h: 40 },
  { x: 780, y: 240, w: 40, h: 240 },
];
const PATROLS = [
  { x: 640, y: 310, baseAngle: Math.PI, sweepTime: 0 },
  { x: 920, y: 420, baseAngle: -Math.PI / 2, sweepTime: 2 },
];

export function createScenario(viewport, { suppressed = true } = {}) {
  const player = {
    ...SPAWN,
    radius: MOVEMENT.radius,
    vx: 0,
    vy: 0,
    speed: 0,
    angle: 0,
    ammo: WEAPON.magazine,
    reserve: WEAPON.reserve,
    coins: DISTRACTION.coins,
    suppressed,
    focus: 0,
    bloom: 0,
    fireCooldown: 0,
    stepTimer: 0,
    lunge: null,
  };
  return {
    player,
    walls: WALLS,
    guards: PATROLS.map(post => ({
      ...post,
      postX: post.x,
      postY: post.y,
      angle: post.baseAngle,
      state: 'PATROL',
      alert: 0,
      stun: 0,
      investigate: 0,
      distraction: null,
      targetX: post.x,
      targetY: post.y,
    })),
    bullets: [],
    coins: [],
    ripples: [],
    camera: createCamera(player, viewport),
    aimTarget: null,
    cqcCandidate: null,
  };
}
