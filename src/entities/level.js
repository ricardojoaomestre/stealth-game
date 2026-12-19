import { DISTRACTION, MOVEMENT, SECURITY, WEAPON } from '../config.js';
import { createCamera } from '../core/camera.js';
import { createMission } from '../systems/missionSystem.js';
import { createSecurity } from '../systems/securitySystem.js';

const SPAWN = { x: 180, y: 285 };
const BOUNDS = { x: 100, y: 100, w: 1000, h: 640 };
const INTEL = { x: 1004, y: 145 };
const EXTRACTION = { x: 185, y: 180, radius: 42 };

const WALLS = [
  { x: 76, y: 76, w: 1048, h: 24 },
  { x: 76, y: 740, w: 1048, h: 24 },
  { x: 76, y: 100, w: 24, h: 640 },
  { x: 1100, y: 100, w: 24, h: 640 },
  // North and south rooms are connected by staggered doorways.
  { x: 400, y: 100, w: 24, h: 136 },
  { x: 400, y: 348, w: 24, h: 194 },
  { x: 400, y: 650, w: 24, h: 90 },
  { x: 760, y: 100, w: 24, h: 74 },
  { x: 760, y: 284, w: 24, h: 306 },
  { x: 760, y: 686, w: 24, h: 54 },
  { x: 100, y: 400, w: 125, h: 24 },
  { x: 332, y: 400, w: 68, h: 24 },
  { x: 424, y: 400, w: 96, h: 24 },
  { x: 628, y: 400, w: 132, h: 24 },
  { x: 784, y: 400, w: 170, h: 24 },
  { x: 1054, y: 400, w: 46, h: 24 },
  // Cover inside the rooms breaks long sightlines.
  { x: 220, y: 530, w: 105, h: 32 },
  { x: 522, y: 224, w: 112, h: 28 },
  { x: 922, y: 285, w: 88, h: 30 },
  { x: 520, y: 545, w: 90, h: 32 },
  { x: 929, y: 551, w: 85, h: 32 },
];

const cameraMount = (x, y, facing, phase) => {
  const [minAngle, maxAngle] = SECURITY.camera.sweeps[facing];
  return { x, y, minAngle, maxAngle, phase };
};
const SECURITY_CAMERAS = [
  cameraMount(350, 390, 'north', 0.1), // West approach
  cameraMount(750, 295, 'west', 0.35), // Central doorway
  cameraMount(1070, 390, 'north', 0.6), // East corridor
];
const ALARM_PANELS = [
  { x: 429, y: 367, angle: 0 },
  { x: 755, y: 516, angle: Math.PI },
  { x: 1095, y: 327, angle: Math.PI },
];

const PATROLS = [
  [
    { x: 485, y: 338, wait: 0.6 },
    { x: 700, y: 338, wait: 0.8 },
    { x: 700, y: 168, wait: 0.55 },
    { x: 485, y: 168, wait: 0.9 },
  ],
  [
    { x: 470, y: 660, wait: 0.6 },
    { x: 688, y: 660, wait: 1.05 },
    { x: 688, y: 478, wait: 0.65 },
    { x: 470, y: 478, wait: 0.8 },
  ],
  [
    { x: 1034, y: 352, wait: 0.7 },
    { x: 849, y: 352, wait: 0.9 },
    { x: 849, y: 191, wait: 0.6 },
    { x: 1034, y: 191, wait: 0.8 },
  ],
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
    bounds: BOUNDS,
    walls: WALLS,
    mission: createMission(INTEL, EXTRACTION),
    security: createSecurity(SECURITY_CAMERAS, ALARM_PANELS),
    guards: PATROLS.map(route => {
      const [{ x, y }, next] = route;
      const angle = Math.atan2(next.y - y, next.x - x);
      return {
        x, y, angle, baseAngle: angle,
        waypoints: route.map(point => ({ ...point })),
        sweepTime: 0,
        pace: 0,
        state: 'PATROL',
        suspicion: 0,
        stun: 0,
      };
    }),
    bodies: [],
    bullets: [],
    coins: [],
    ripples: [],
    camera: createCamera(player, viewport),
    aimTarget: null,
    cqcCandidate: null,
  };
}
