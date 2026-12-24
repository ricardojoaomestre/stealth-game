import { AIM, ESCORT, MOVEMENT, VIP } from '../config.js';
import { createCamera } from '../core/camera.js';
import { createDoors } from '../systems/doorSystem.js';
import { createJuice } from '../systems/juiceSystem.js';
import { createLighting, updateConcealment } from '../systems/lightingSystem.js';
import { createMission } from '../systems/missionSystem.js';
import { createSecurity } from '../systems/securitySystem.js';
import { createTutorial } from '../systems/tutorialSystem.js';
import { LEVELS } from './levels/index.js';

export function createScenario(viewport, { level = LEVELS[0], suppressed = true, autoLockEnabled = AIM.autoLockEnabled } = {}) {
  const player = {
    ...level.playerSpawn,
    radius: MOVEMENT.radius,
    vx: 0,
    vy: 0,
    speed: 0,
    ammo: level.startingAmmo.mag,
    reserve: level.startingAmmo.reserve,
    coins: level.startingAmmo.coins,
    keycards: new Set(),
    suppressed,
    autoLockEnabled,
    focus: 0,
    bloom: 0,
    fireCooldown: 0,
    stepTimer: 0,
    lunge: null,
    draggedBody: null,
    armed: true,
    weaponLock: 0,
  };
  const world = {
    player,
    bounds: { ...level.bounds },
    walls: level.walls.map(wall => ({ ...wall })),
    doors: createDoors(level.doors),
    ...createLighting(level.lights, level.lightSwitches),
    keycards: (level.keycards ?? []).map(card => ({ ...card })),
    targets: (level.targets ?? []).map(target => ({ ...target })),
    mission: createMission(level.objectives, level.extraction, {
      requireUnarmedExtract: level.requireUnarmedExtract === true,
    }),
    tutorial: createTutorial(level.tutorial),
    security: createSecurity(level.cameras, level.alarmPanels),
    guards: level.guards.map(({ waypoints = [], angle: facing, ...post }) => {
      const { x, y } = post;
      const next = waypoints.find(point => point.x !== x || point.y !== y);
      const angle = facing ?? (next ? Math.atan2(next.y - y, next.x - x) : 0);
      return {
        ...post, angle, baseAngle: angle,
        waypoints: waypoints.map(point => ({ ...point })),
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
    juice: createJuice(),
    camera: createCamera(player, viewport),
    aimTarget: null,
    cqcCandidate: null,
    peekCandidate: null,
    theme: level.theme ?? 'facility',
    corpseAwareness: level.corpseAwareness !== false,
    hostages: (level.hostages ?? []).map(hostage => ({
      angle: 0, ...hostage, radius: ESCORT.radius, freed: false, following: false, vx: 0, vy: 0, speed: 0,
    })),
    vip: level.vip ? {
      angle: 0, ...level.vip, radius: VIP.radius, hitRadius: VIP.hitRadius, state: 'idle', seesPlayer: false,
      vx: 0, vy: 0, speed: 0, pace: 0,
    } : null,
    metalDetectors: (level.metalDetectors ?? []).map(gate => ({ ...gate, cooldown: 0, tripped: false })),
    droppedWeapon: null,
    requireUnarmedExtract: level.requireUnarmedExtract === true,
  };
  updateConcealment(world);
  return world;
}
