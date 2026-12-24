import { describe, expect, it } from 'vitest';
import { CQC, DOOR } from '../config.js';
import { circleAabb, isCirclePathClear } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import { getLevel } from '../entities/levels/index.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { throwCoin, updateDistractions } from './distractions.js';
import { canOperateDoor, doorCandidate, doorFootprint, interactDoor, updateDoors } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { flipLightSwitch } from './lightingSystem.js';
import { createMission, missionEnded, startObjectiveInteraction, stealthRating, tacticalBreakdown, updateMission } from './missionSystem.js';
import { fireShot, tryTakedown, updateBullets, updateKoStaggers, updatePlayer } from './playerSystem.js';
import { createSecurity, facilityAlarmActive, sabotageCandidate, startSabotage, triggerFacilityAlarm, updateSecurity } from './securitySystem.js';

const intel = { id: 'intel', type: 'INTEL', label: 'Intel', holdTime: 1.5, x: 100, y: 0 };
const extraction = { x: 0, y: 0, radius: 40 };
const perimeter = getLevel('perimeter-breach');
const surveillance = getLevel('surveillance-wing');
const commandVault = getLevel('command-vault');
const missionWorld = (overrides = {}) => makeWorld({ mission: createMission([intel], extraction), ...overrides });

describe('mission progression', () => {
  // Delays are fixed-step waits that let the live patrols and cameras pass.
  it.each([
    {
      level: perimeter, hold: 200,
      outbound: [[176, 180], [560, 180], [560, 340], [660, 340], [900, 180], [1155, 215]],
      inbound: [[900, 180], [660, 340], [560, 340], [560, 180], [176, 180], [176, 204]],
    },
    {
      level: surveillance, hold: 200,
      outbound: [
        [176, 200], [300, 200], [420, 460], [560, 460], [700, 460], [700, 420], [700, 220],
        [560, 220], [560, 330, 0, null, false, true],
        [700, 220, 900], [700, 420], [700, 460], [1040, 460], [1180, 200], [1260, 210],
      ],
      inbound: [
        [1180, 200], [1040, 460], [700, 460], [420, 460], [176, 300], [176, 204],
      ],
    },
    {
      level: commandVault, hold: 200,
      outbound: [
        [176, 560, 600], [300, 600], [300, 700], [250, 820],
        [300, 760], [480, 760], [600, 760], [600, 400], [700, 180], [1000, 148, 0, null, false, true],
        [900, 180], [1080, 490], [1200, 490], [1300, 220], [1360, 220],
      ],
      inbound: [
        [1300, 180, 900], [1160, 490], [900, 400], [900, 180], [700, 180],
        [560, 360], [480, 360], [300, 200], [176, 196],
      ],
    },
  ])('supports a full GHOST run in $level.id with live patrols', ({ level, hold, outbound, inbound, pauseAfterClosing }) => {
    const world = createScenario({ width: 800, height: 600 }, { level });
    const tick = (x = 0, y = 0, tilt = 0) => {
      updatePlayer(world, { movement: { x, y, tilt, silent: true }, aim: { kind: 'auto' } }, STEP);
      updateDistractions(world, STEP);
      updateSecurity(world, STEP);
      updateGuards(world, STEP);
      updateDoors(world, STEP);
      updateMission(world, STEP, tilt > 0);
      if (world.mission.metrics.detections) {
        const { player, mission } = world;
        throw new Error(`${mission.firstDetectionCause} detected the player at ${player.x.toFixed(1)}, ` +
          `${player.y.toFixed(1)} after ${mission.elapsed.toFixed(2)}s`);
      }
    };
    const wait = frames => { for (let i = 0; i < frames; i++) tick(); };
    const walk = points => {
      for (const [x, y, delay = 0, bait, switchLight, disableCam] of points) {
        wait(delay);
        let reached = false;
        const operated = new Set();
        for (let i = 0; i < 1500; i++) {
          const dx = x - world.player.x;
          const dy = y - world.player.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 5) { reached = true; break; }
          const clear = rect => isCirclePathClear(world.player.x, world.player.y, x, y, world.player.radius, [rect]);
          const door = doorCandidate(world, door => !operated.has(door) && canOperateDoor(world, door) &&
            (door.isOpen ? clear(door) && !clear(doorFootprint(door)) : !clear(door)));
          if (door) {
            const closing = door.isOpen;
            if (interactDoor(world, door)) {
              operated.add(door);
              if (closing && pauseAfterClosing) {
                wait(Math.ceil(DOOR.swingTime / STEP) + 2);
                continue;
              }
            }
          }
          tick(dx / distance, dy / distance, Math.min(1, distance / 20));
        }
        const { player } = world;
        expect(reached, `reached (${x}, ${y}) from (${player.x.toFixed(1)}, ${player.y.toFixed(1)}) at ${world.mission.elapsed.toFixed(2)}s`).toBe(true);
        if (switchLight) expect(flipLightSwitch(world)).toBe(true);
        if (disableCam) {
          const panel = sabotageCandidate(world);
          expect(startSabotage(world, panel)).toBe(true);
        }
        if (bait) {
          expect(throwCoin(world, { kind: 'pointer', x: bait[0], y: bait[1] }, { x: 0, y: 0, zoom: 1 })).toBe(true);
        }
      }
    };
    walk(outbound);
    wait(hold);
    expect(world.mission.phase).toBe('EXTRACT');
    walk(inbound);
    expect(world.mission.phase).toBe('COMPLETE');
    expect(stealthRating(world.mission.metrics)).toBe('GHOST');
  });

  it('locks extraction until a full 1.5-second uninterrupted hold on the edge of the intel ring', () => {
    const world = missionWorld();
    const { player, mission } = world;
    updateMission(world, 2);
    expect(mission.phase).toBe('OBJECTIVES');
    player.x = 144.01;
    updateMission(world, 2);
    expect(mission.objectives[0].progress).toBe(0);
    player.x = 144;
    for (let i = 0; i < 179; i++) updateMission(world, STEP);
    expect(mission.phase).toBe('OBJECTIVES');
    updateMission(world, STEP);
    expect(mission.phase).toBe('EXTRACT');
    expect(mission.objectives[0].progress).toBe(1.5);
    player.x = extraction.x;
    updateMission(world, STEP);
    expect(mission.phase).toBe('COMPLETE');
    const endedAt = mission.elapsed;
    updateMission(world, 10);
    expect(mission.elapsed).toBe(endedAt);
  });

  it('resets progress on departure, movement intent, residual speed, and grabbing a guard', () => {
    const world = missionWorld({ player: makePlayer({ x: intel.x + 36 }) });
    const { player, mission } = world;
    for (const [disrupt, undo, moving] of [
      [() => { player.x = 145; }, () => { player.x = intel.x + 36; }],
      [() => {}, () => {}, true],
      [() => { player.speed = 16; }, () => { player.speed = 0; }],
      [() => { player.lunge = {}; }, () => { player.lunge = null; }],
    ]) {
      updateMission(world, 1);
      expect(mission.objectives[0].progress).toBe(1);
      disrupt();
      updateMission(world, STEP, moving);
      expect(mission.objectives[0].progress).toBe(0);
      undo();
    }
    updateMission(world, 1.49);
    expect(mission.phase).toBe('OBJECTIVES');
  });

  it('does not allow collecting intel through a wall even inside the radius', () => {
    const world = missionWorld({
      player: makePlayer({ x: 72 }),
      walls: [{ x: 88, y: -40, w: 4, h: 80 }],
    });
    updateMission(world, 2);
    expect(world.mission.objectives[0].progress).toBe(0);
  });

  it.each(['HACK', 'SABOTAGE', 'INTEL'])('keeps the %s desk solid while its interaction ring stays walkable', type => {
    const player = makePlayer({ x: 25 });
    const mission = createMission([{ ...intel, type }], extraction);
    const world = makeWorld({ player, mission });
    const [objective] = mission.objectives;
    expect(objective.desk).toEqual({ x: 84, y: -10, w: 32, h: 20 });
    const controls = { movement: { x: 1, y: 0, tilt: 1, silent: true }, aim: { kind: 'auto' } };
    for (let i = 0; i < 180; i++) updatePlayer(world, controls, STEP);
    expect(player.x).toBeCloseTo(68);
    expect(circleAabb(player.x, player.y, player.radius, objective.desk)).toBeNull();
    expect(startObjectiveInteraction(world, false, type)).toBe(true);
    updateMission(world, intel.holdTime);
    expect(mission.phase).toBe('EXTRACT');
    updatePlayer(world, controls, STEP);
    expect(player.x).toBeCloseTo(68);
  });

  it('lets OPEN settle drift without bypassing the hold or accepting the wrong interaction', () => {
    const world = missionWorld({ player: makePlayer({ x: intel.x, speed: 25, vx: 25 }) });
    expect(startObjectiveInteraction(world, true, 'INTEL')).toBe(false);
    expect(startObjectiveInteraction(world, false, 'SABOTAGE')).toBe(false);
    expect(startObjectiveInteraction(world, false, 'INTEL')).toBe(true);
    expect(world.player).toMatchObject({ speed: 0, vx: 0, vy: 0 });
    updateMission(world, intel.holdTime - STEP);
    expect(world.mission.phase).toBe('OBJECTIVES');
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('EXTRACT');
  });

  it('lets parallel objectives finish out of order and requires all of them before extraction', () => {
    const other = { ...intel, id: 'other', x: -100, holdTime: 0.5 };
    const mission = createMission([intel, other], extraction);
    const world = makeWorld({ mission, player: makePlayer(other) });
    updateMission(world, 0.5);
    expect([...mission.completed]).toEqual(['other']);
    Object.assign(world.player, extraction);
    updateMission(world, 1);
    expect(mission.phase).toBe('OBJECTIVES');
    Object.assign(world.player, intel);
    updateMission(world, 1.5);
    expect(mission.phase).toBe('EXTRACT');
  });

  it('keeps the records file locked until the yellow card opens the vault', () => {
    const world = createScenario({ width: 390, height: 844 }, { level: commandVault });
    const { mission, player } = world;
    const [card, file] = mission.objectives;
    const vault = world.doors.find(door => door.id === 'records-vault');
    expect(vault.locked).toBe(true);
    Object.assign(player, { x: file.x, y: file.y });
    updateMission(world, file.holdTime);
    expect(file.progress).toBe(0);
    expect(file.completed).toBe(false);
    Object.assign(player, { x: card.x, y: card.y });
    world.player.keycards.add('YELLOW');
    updateMission(world, STEP);
    expect(card.completed).toBe(true);
    vault.locked = false;
    vault.isOpen = true;
    vault.swing = 1;
    Object.assign(player, { x: file.x, y: file.y });
    updateMission(world, file.holdTime);
    expect(mission.phase).toBe('EXTRACT');
  });

  it('lets a detected player escape and extract as OPERATIVE without counting contact every tick', () => {
    const guard = makeGuard({ x: -100 });
    const world = missionWorld({ player: makePlayer(intel), guards: [guard] });
    for (let i = 0; i < 180; i++) {
      updateGuards(world, STEP);
      updateMission(world, STEP);
    }
    expect(world.mission.metrics.detections).toBe(1);
    expect(world.mission.phase).toBe('EXTRACT');
    expect(world.mission.exposure).toBeGreaterThan(0);
    world.player.x = extraction.x;
    world.walls = [{ x: (guard.x + extraction.x) / 2, y: -40, w: 1, h: 80 }];
    updateGuards(world, STEP);
    updateMission(world, STEP);
    expect(world.mission.exposure).toBe(0);
    expect(world.mission.phase).toBe('COMPLETE');
    expect(stealthRating(world.mission.metrics)).toBe('OPERATIVE');
  });

  it('compromises the mission after two uninterrupted seconds in a spotted guard’s view', () => {
    const guard = makeGuard({ state: 'ALERT', suspicion: 1, seesPlayer: true });
    const world = missionWorld({ guards: [guard] });
    for (let i = 0; i < 239; i++) updateMission(world, STEP);
    expect(missionEnded(world.mission)).toBe(false);
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('COMPROMISED');
    expect(world.mission.failureReason).toBe('Spotted by Guard');
    expect(missionEnded(world.mission)).toBe(true);
  });

  it('keeps the mission active when a facility alarm dispatches guards without a sighting', () => {
    const world = createScenario({ width: 800, height: 600 }, { level: perimeter });
    const [guard] = world.guards;
    guard.alarmRun = { panel: world.security.panels[0] };
    guard.target = { x: world.player.x, y: world.player.y };
    triggerFacilityAlarm(world, guard);
    expect(facilityAlarmActive(world)).toBe(true);
    expect(world.guards.every(guard => guard.state === 'ALERT')).toBe(true);
    updateMission(world, 3);
    expect(world.mission.phase).toBe('OBJECTIVES');
    expect(world.mission.failureReason).toBeNull();
    guard.seesPlayer = true;
    updateMission(world, 2);
    expect(tacticalBreakdown(world.mission)).toBe('Facility Alarm Triggered');
  });

  it('attributes capture to a camera dispatch without failing immediately on the camera pulse', () => {
    const guard = makeGuard({ x: -75 });
    const security = createSecurity([{ x: -100, y: 0, minAngle: 0, maxAngle: 0 }]);
    const world = missionWorld({ guards: [guard], security });
    updateSecurity(world, 2);
    expect(world.mission.metrics.detections).toBe(1);
    updateMission(world, 2);
    expect(world.mission.phase).toBe('OBJECTIVES');
    for (let i = 0; i < 240; i++) {
      updateGuards(world, STEP);
      updateMission(world, STEP);
    }
    expect(tacticalBreakdown(world.mission)).toBe('Caught by Security Camera');
  });

  it('retains a body lead through glimpses that then grow into a confirmed sighting', () => {
    const guard = makeGuard();
    const world = missionWorld({
      player: makePlayer({ x: -250 }), guards: [guard], bodies: [{ x: 180, y: 0 }],
    });
    updateGuards(world, STEP);
    expect(guard.target.kind).toBe('body');
    expect(world.mission.failureReason).toBeNull();
    world.player.x = 100;
    for (let i = 0; i < 360; i++) {
      updateGuards(world, STEP);
      updateMission(world, STEP);
    }
    expect(tacticalBreakdown(world.mission)).toBe('Downed Body Discovered');
  });

  it('clears the previous lead when contact breaks and does not blame a later camera for an existing capture', () => {
    const guard = makeGuard({ state: 'ALERT', seesPlayer: true, alertCause: 'camera' });
    const world = missionWorld({ guards: [guard] });
    updateMission(world, 1);
    guard.seesPlayer = false;
    updateMission(world, STEP);
    Object.assign(guard, { seesPlayer: true, alertCause: 'guard' });
    updateMission(world, 1);
    guard.alertCause = 'camera';
    updateMission(world, 1);
    expect(tacticalBreakdown(world.mission)).toBe('Spotted by Guard');
  });
});

describe('mission metrics', () => {
  it.each([
    [{}, 'Ghost Run — Zero Detections & Zero Shots'],
    [{ shotsFired: 1 }, 'Clean Infiltration — Zero Alarms'],
    [{ detections: 1 }, 'Clean Infiltration — Zero Alarms'],
    [{ alarms: 1 }, 'Extraction Secured — Escaped a Facility Alarm'],
  ])('reports a victory highlight from the run metrics: %j', (metrics, highlight) => {
    const world = missionWorld({ mission: createMission([], extraction) });
    Object.assign(world.mission.metrics, metrics);
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('COMPLETE');
    expect(tacticalBreakdown(world.mission)).toBe(highlight);
  });

  it('rates a facility alarm as OPERATIVE even without a confirmed sighting', () => {
    expect(stealthRating({ detections: 0, kills: 0, alarms: 1 })).toBe('OPERATIVE');
  });

  it('counts live rounds and bullet kills, not blocked triggers or dry fires', () => {
    const guard = makeGuard({ x: 100 });
    const world = missionWorld({ player: makePlayer({ focus: 1 }), guards: [guard] });
    expect(fireShot(world, 0, () => 0.5)).toBe('suppressed');
    expect(fireShot(world, 0, () => 0.5)).toBeUndefined();
    updateBullets(world, 0.2);
    expect(guard.koTimer).toBeGreaterThan(0);
    updateKoStaggers(world, 1);
    Object.assign(world.player, { ammo: 0, fireCooldown: 0 });
    expect(fireShot(world, 0)).toBe('dry');
    expect(world.bodies).toMatchObject([{ lethal: true }]);
    expect(world.bodies[0].sourceGuard).toBe(guard);
    expect(world.guards).toHaveLength(0);
    expect(world.mission.metrics).toEqual({ detections: 0, kills: 1, shotsFired: 1, takedowns: 0, alarms: 0 });
    expect(stealthRating(world.mission.metrics)).toBe('SHADOW');
  });

  it('reports the unsuppressed sound after the suppressor is switched off', () => {
    const world = missionWorld({ player: makePlayer({ suppressed: false }) });
    expect(fireShot(world, 0, () => 0.5)).toBe('loud');
    expect(world.mission.metrics.shotsFired).toBe(1);
  });

  it('counts completed nonlethal takedowns and creates an unconscious body without losing GHOST', () => {
    const guard = makeGuard({ x: 40 });
    const world = missionWorld({ guards: [guard] });
    expect(tryTakedown(world)).toBe(true);
    expect(world.mission.metrics.takedowns).toBe(0);
    updatePlayer(world, {}, CQC.duration);
    expect(world.bodies).toMatchObject([{ x: 40, lethal: false }]);
    expect(world.bodies[0].sourceGuard).toBe(guard);
    expect(world.guards).toHaveLength(0);
    expect(world.mission.metrics).toEqual({ detections: 0, kills: 0, shotsFired: 0, takedowns: 1, alarms: 0 });
    expect(stealthRating(world.mission.metrics)).toBe('GHOST');
  });

  it('creates a fresh mission, body list, and patrol routes on replay', () => {
    const viewport = { width: 800, height: 600 };
    const world = createScenario(viewport, { level: perimeter });
    world.mission.phase = 'COMPROMISED';
    world.mission.metrics.shotsFired = 4;
    world.bodies.push({ x: 200, y: 200 });
    world.guards[0].waypoints[0].wait = -1;
    const replay = createScenario(viewport, { level: perimeter });
    expect(replay.mission).toMatchObject({ phase: 'OBJECTIVES', elapsed: 0, objectives: [{ progress: 0 }] });
    expect(replay.mission.metrics).toEqual({ detections: 0, kills: 0, shotsFired: 0, takedowns: 0, alarms: 0 });
    expect(replay.bodies).toEqual([]);
    expect(replay.guards[0].waypoints[0].wait).toBeGreaterThan(0);
  });
});
