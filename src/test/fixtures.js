import { DISTRACTION, LOOP, MOVEMENT } from '../config.js';

export const PLAYER_RADIUS = MOVEMENT.radius;
export const STEP = LOOP.step;

/** Horizontal slab; circle approaches from above along a diagonal. */
export const DIAGONAL_SLIDE_WALLS = [{ x: 0, y: 200, w: 500, h: 40 }];

/** Concave corner (playable space is north-east of the vertex). */
export const INSIDE_CORNER_WALLS = [
  { x: 0, y: 0, w: 40, h: 280 },
  { x: 0, y: 280, w: 320, h: 40 },
];

/** Static patrol aisle geometry for movement and line-of-sight regressions. */
export const LEVEL_WALLS = [
  { x: 450, y: 180, w: 40, h: 260 },
  { x: 450, y: 520, w: 260, h: 40 },
  { x: 780, y: 240, w: 40, h: 240 },
];

/** Doorway in a horizontal wall segment (used for isCirclePathClear and moveCircle). */
export function doorwayWalls(gapWidth, { y = 200, h = 40, leftSpan = 100, rightSpan = 220 } = {}) {
  return [
    { x: 0, y, w: leftSpan, h },
    { x: leftSpan + gapWidth, y, w: rightSpan, h },
  ];
}

export function doorwayCenterX(gapWidth, { leftSpan = 100 } = {}) {
  return leftSpan + gapWidth / 2;
}

export function makePlayer(overrides = {}) {
  return {
    x: 0,
    y: 0,
    radius: PLAYER_RADIUS,
    vx: 0,
    vy: 0,
    speed: 0,
    angle: 0,
    ammo: 6,
    reserve: 12,
    coins: DISTRACTION.coins,
    suppressed: true,
    focus: 0,
    bloom: 0,
    fireCooldown: 0,
    stepTimer: 0,
    lunge: null,
    armed: true,
    weaponLock: 0,
    ...overrides,
  };
}

export function makeGuard(overrides = {}) {
  return {
    x: 0,
    y: 0,
    angle: 0,
    baseAngle: 0,
    sweepTime: 0,
    state: 'PATROL',
    suspicion: 0,
    stun: 0,
    postX: overrides.x ?? 0,
    postY: overrides.y ?? 0,
    ...overrides,
  };
}

export function makeWorld(overrides = {}) {
  return {
    player: makePlayer(),
    walls: [],
    guards: [],
    bullets: [],
    coins: [],
    ripples: [],
    camera: { trauma: 0, x: 0, y: 0, time: 0 },
    cqcCandidate: null,
    aimTarget: null,
    corpseAwareness: true,
    hostages: [],
    vip: null,
    metalDetectors: [],
    droppedWeapon: null,
    ...overrides,
  };
}