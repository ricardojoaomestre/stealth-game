import { describe, expect, it } from 'vitest';
import { SECURITY } from '../config.js';
import { createScenario } from '../entities/level.js';
import { LEVELS } from '../entities/levels/index.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { updateCheckpoint } from './checkpointSystem.js';
import { createDoors, updateDoors } from './doorSystem.js';
import { updateEscort } from './escortSystem.js';
import { updateGuards } from './guardAI.js';
import { createMission, updateMission } from './missionSystem.js';
import { contextualActions, dropWeapon, fireShot, interactContext, reload, takeWeapon, updateBullets, updateKoStaggers } from './playerSystem.js';
import { createSecurity, facilityAlarmActive, raiseFacilityAlarm, updateSecurity } from './securitySystem.js';
import { updateVip } from './vipSystem.js';

const hiddenPlayer = (overrides = {}) => makePlayer({ x: -1000, ...overrides });

describe('campaign simulation schema', () => {
  it('keeps maps loadable with optional campaign defaults', () => {
    const level = { ...LEVELS[0] };
    delete level.theme;
    delete level.corpseAwareness;
    delete level.hostages;
    delete level.vip;
    delete level.metalDetectors;
    delete level.requireUnarmedExtract;
    const world = createScenario({ width: 800, height: 600 }, { level });
    expect(world).toMatchObject({
      theme: 'facility', corpseAwareness: true, hostages: [], vip: null, metalDetectors: [], droppedWeapon: null,
    });
    expect(world.player).toMatchObject({ armed: true, weaponLock: 0 });
    expect(world.mission.requireUnarmedExtract).toBe(false);
  });
});

describe('corpse awareness', () => {
  it('lets guards ignore bodies when corpseAwareness is false and still discover them when true', () => {
    const body = { x: 120, y: 0 };
    const aware = makeGuard();
    const unaware = makeGuard();
    const seen = makeWorld({
      player: hiddenPlayer(), guards: [aware], bodies: [body], corpseAwareness: true,
    });
    const ignored = makeWorld({
      player: hiddenPlayer(), guards: [unaware], bodies: [{ ...body }], corpseAwareness: false,
    });
    updateGuards(seen, STEP);
    updateGuards(ignored, STEP);
    expect(aware.state).toBe('SUSPICIOUS');
    expect(aware.target).toMatchObject({ kind: 'body' });
    expect(unaware.state).toBe('PATROL');
    expect(unaware.seenBodies).toBeUndefined();
  });

  it('lets a live camera notice a body when corpseAwareness is true', () => {
    const cameraMount = { x: 0, y: 0, minAngle: 0, maxAngle: 0 };
    const world = makeWorld({
      player: hiddenPlayer(),
      bodies: [{ x: 110, y: 0 }],
      security: createSecurity([cameraMount]),
      mission: createMission([], { x: 500, y: 500, radius: 25 }),
      corpseAwareness: true,
    });
    const [camera] = world.security.cameras;
    for (let i = 0; i < Math.round(SECURITY.camera.detectionTime / STEP) + 2; i++) updateSecurity(world, STEP);
    expect(camera.suspicion).toBe(1);
    expect(facilityAlarmActive(world)).toBe(true);
    expect(world.mission.metrics.alarms).toBe(1);

    const blocked = makeWorld({
      player: hiddenPlayer(),
      bodies: [{ x: 110, y: 0 }],
      walls: [{ x: 50, y: -40, w: 10, h: 80 }],
      security: createSecurity([cameraMount]),
      corpseAwareness: true,
    });
    updateSecurity(blocked, 1);
    expect(blocked.security.cameras[0].suspicion).toBe(0);

    const unaware = makeWorld({
      player: hiddenPlayer(),
      bodies: [{ x: 110, y: 0 }],
      security: createSecurity([cameraMount]),
      corpseAwareness: false,
    });
    updateSecurity(unaware, 1);
    expect(unaware.security.cameras[0].suspicion).toBe(0);
  });
});

describe('weapon drop, pickup, and checkpoints', () => {
  it('drops and recovers the gun, and alarms a detector only while armed', () => {
    const world = makeWorld({
      player: makePlayer({ x: 0, y: 0, ammo: 4, reserve: 8 }),
      security: createSecurity(),
      mission: createMission([], { x: 400, y: 0, radius: 30 }),
      metalDetectors: [{ id: 'gate', x: -10, y: -20, w: 20, h: 40, cooldown: 0, tripped: false }],
    });
    expect([...contextualActions(world)].map(action => action.description ?? action.label)).toContain('DROP GUN');
    expect(dropWeapon(world)).toBe(true);
    expect(world.player).toMatchObject({ armed: false, ammo: 0, reserve: 0 });
    expect(world.droppedWeapon).toMatchObject({ ammo: 4, reserve: 8 });
    expect(fireShot(world, 0)).toBe('dry');
    expect(reload(world)).toBeUndefined();
    expect(world.player.ammo).toBe(0);

    updateCheckpoint(world, STEP);
    expect(facilityAlarmActive(world)).toBe(false);

    world.player.weaponLock = 0;
    expect(takeWeapon(world)).toBe(true);
    expect(world.player).toMatchObject({ armed: true, ammo: 4, reserve: 8 });
    expect(world.droppedWeapon).toBeNull();

    updateCheckpoint(world, STEP);
    expect(facilityAlarmActive(world)).toBe(true);
    const alarms = world.mission.metrics.alarms;
    updateCheckpoint(world, STEP);
    expect(world.mission.metrics.alarms).toBe(alarms);
  });

  it('requires the player to be unarmed before extracting when the mission asks for it', () => {
    const extraction = { x: 0, y: 0, radius: 40 };
    const world = makeWorld({
      player: makePlayer({ x: 0, y: 0, armed: true }),
      mission: createMission([], extraction, { requireUnarmedExtract: true }),
    });
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('EXTRACT');
    world.player.armed = false;
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('COMPLETE');
  });
});

describe('hostage rescue', () => {
  it('follows a freed hostage and withholds extraction until that hostage arrives', () => {
    const hostage = {
      id: 'h1', x: 20, y: 0, angle: 0, radius: 14, freed: false, following: false, vx: 0, vy: 0, speed: 0,
    };
    const extraction = { x: 200, y: 0, radius: 36 };
    const world = makeWorld({
      player: makePlayer({ x: 0, y: 0, angle: 0 }),
      hostages: [hostage],
      mission: createMission([{ id: 'rescue', type: 'RESCUE', hostageId: 'h1', x: 20, y: 0, label: 'Hostage' }], extraction),
    });
    expect([...contextualActions(world)].some(action => action.kind === 'ESCORT')).toBe(true);
    expect(interactContext(world, false)).toBe(true);
    expect(hostage).toMatchObject({ freed: true, following: true });
    updateMission(world, STEP);
    expect(world.mission.objectives[0].completed).toBe(true);
    expect(world.mission.phase).toBe('EXTRACT');

    world.player.x = 80;
    for (let i = 0; i < 180; i++) updateEscort(world, STEP);
    expect(hostage.x).toBeGreaterThan(30);
    expect(Math.hypot(hostage.x - world.player.x, hostage.y - world.player.y)).toBeLessThan(50);

    Object.assign(world.player, extraction);
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('EXTRACT');
    Object.assign(hostage, extraction);
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('COMPLETE');
  });

  it('treats a seen freed hostage as a detection lead', () => {
    const hostage = {
      id: 'h1', x: 90, y: 0, radius: 14, freed: true, following: true, vx: 0, vy: 0, speed: 0, angle: 0,
    };
    const guard = makeGuard();
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard], hostages: [hostage] });
    for (let i = 0; i < 80; i++) updateGuards(world, STEP);
    expect(guard.state === 'SUSPICIOUS' || guard.state === 'ALERT').toBe(true);
    expect(guard.target).toMatchObject({ kind: 'hostage', x: 90, y: 0 });
  });
});

describe('VIP', () => {
  it('flees on alarm, compromises on escape, and completes ELIMINATE when killed', () => {
    const vip = {
      id: 'vip', x: 40, y: 0, angle: Math.PI, radius: 16, hitRadius: 18, state: 'idle', seesPlayer: false,
      escape: { x: 220, y: 0 }, vx: 0, vy: 0, speed: 0,
    };
    const world = makeWorld({
      player: hiddenPlayer(),
      vip,
      security: createSecurity(),
      mission: createMission([{ id: 'kill', type: 'ELIMINATE', vipId: 'vip', x: 40, y: 0, label: 'VIP' }], {
        x: 500, y: 0, radius: 30,
      }),
    });
    updateVip(world, STEP);
    expect(vip.state).toBe('idle');
    raiseFacilityAlarm(world, world.player, 'alarm');
    for (let i = 0; i < 240; i++) updateVip(world, STEP);
    expect(vip.state).toBe('flee');
    expect(vip.x).toBeGreaterThan(40);

    const escaped = {
      ...vip, x: 80, y: 0, state: 'flee', route: null,
    };
    const escapeWorld = makeWorld({
      player: hiddenPlayer(),
      vip: escaped,
      security: createSecurity(),
      mission: createMission([], { x: 500, y: 0, radius: 30 }),
    });
    raiseFacilityAlarm(escapeWorld, escapeWorld.player, 'alarm');
    for (let i = 0; i < 180; i++) updateVip(escapeWorld, STEP);
    expect(escapeWorld.mission.phase).toBe('COMPROMISED');
    expect(escapeWorld.mission.failureReason).toBe('VIP Escaped');

    const target = {
      id: 'vip', x: 100, y: 0, angle: 0, radius: 16, hitRadius: 18, state: 'idle', seesPlayer: false,
      escape: { x: 300, y: 0 },
    };
    const killWorld = makeWorld({
      player: makePlayer({ x: 0, y: 0, focus: 1, ammo: 3 }),
      vip: target,
      mission: createMission([{ id: 'kill', type: 'ELIMINATE', vipId: 'vip', x: 100, y: 0, label: 'VIP' }], {
        x: 500, y: 0, radius: 30,
      }),
    });
    expect(fireShot(killWorld, 0, () => 0.5)).toBe('suppressed');
    updateBullets(killWorld, 0.2);
    expect(target.koTimer).toBeGreaterThan(0);
    expect(target.state).not.toBe('dead');
    updateKoStaggers(killWorld, 1);
    expect(target.state).toBe('dead');
    expect(killWorld.bodies).toHaveLength(1);
    expect(killWorld.mission.metrics.kills).toBe(1);
    updateMission(killWorld, STEP);
    expect(killWorld.mission.objectives[0].completed).toBe(true);
    expect(killWorld.mission.phase).toBe('EXTRACT');
  });

  it('opens an unlocked door while fleeing and waits at a locked door', () => {
    const makeFleeWorld = locked => {
      const vip = {
        id: 'vip', x: 0, y: 0, angle: 0, radius: 16, hitRadius: 18, state: 'idle', seesPlayer: false,
        escape: { x: 180, y: 0 },
      };
      const world = makeWorld({
        player: hiddenPlayer(),
        vip,
        walls: [
          { x: -80, y: -80, w: 300, h: 20 }, { x: -80, y: 80, w: 300, h: 20 },
          { x: -80, y: -80, w: 20, h: 180 }, { x: 200, y: -80, w: 20, h: 180 },
          { x: 90, y: -60, w: 20, h: 21 }, { x: 90, y: 39, w: 20, h: 41 },
        ],
        doors: createDoors([{ id: 'gate', x: 90, y: -39, w: 20, h: 78, hinge: 'top', locked }]),
        security: createSecurity(),
        mission: createMission([], { x: 500, y: 0, radius: 20 }),
      });
      raiseFacilityAlarm(world, world.player, 'alarm');
      for (let i = 0; i < 800; i++) {
        updateVip(world, STEP);
        updateDoors(world, STEP);
      }
      return world;
    };
    const open = makeFleeWorld(false);
    expect(open.mission.failureReason).toBe('VIP Escaped');
    const locked = makeFleeWorld(true);
    expect(locked.doors[0].isOpen).toBe(false);
    expect(locked.vip.x).toBeLessThan(90);
    expect(locked.mission.phase).toBe('EXTRACT');
  });
});
