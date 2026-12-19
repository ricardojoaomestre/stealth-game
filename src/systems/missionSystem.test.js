import { describe, expect, it } from 'vitest';
import { CQC } from '../config.js';
import { createScenario } from '../entities/level.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { updateGuards } from './guardAI.js';
import { createMission, missionEnded, stealthRating, updateMission } from './missionSystem.js';
import { fireShot, tryTakedown, updateBullets, updatePlayer } from './playerSystem.js';
import { updateSecurity } from './securitySystem.js';

const intel = { x: 100, y: 0 };
const extraction = { x: 0, y: 0, radius: 40 };
const missionWorld = (overrides = {}) => makeWorld({ mission: createMission(intel, extraction), ...overrides });

describe('mission progression', () => {
  it('supports a full GHOST run through the authored rooms with live guards and cameras', () => {
    const world = createScenario({ width: 800, height: 600 });
    const tick = (x = 0, y = 0, tilt = 0) => {
      updatePlayer(world, { movement: { x, y, tilt, silent: true }, aim: { kind: 'auto' } }, STEP);
      updateSecurity(world, STEP);
      updateGuards(world, STEP);
      updateMission(world, STEP, tilt > 0);
    };
    const wait = frames => { for (let i = 0; i < frames; i++) tick(); };
    const walk = points => {
      for (const [x, y] of points) {
        let reached = false;
        for (let i = 0; i < 650; i++) {
          const dx = x - world.player.x;
          const dy = y - world.player.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 5) { reached = true; break; }
          tick(dx / distance, dy / distance, Math.min(1, distance / 20));
        }
        expect(reached, `reached (${x}, ${y})`).toBe(true);
      }
    };
    wait(210); // Cross the main corridor as the central camera sweeps away.
    walk([[680, 285], [704, 224], [815, 224], [815, 124], [1004, 124]]);
    wait(545); // Secure the intel, then wait for the return crossing.
    expect(world.mission.phase).toBe('EXTRACT');
    walk([[815, 124], [815, 224], [704, 224], [680, 285], [185, 285], [185, 180]]);
    expect(world.mission.phase).toBe('COMPLETE');
    expect(stealthRating(world.mission.metrics)).toBe('GHOST');
  });

  it('locks extraction until a full 1.5-second uninterrupted hold on the edge of the intel ring', () => {
    const world = missionWorld();
    const { player, mission } = world;
    updateMission(world, 2);
    expect(mission.phase).toBe('INTEL');
    player.x = 140.01;
    updateMission(world, 2);
    expect(mission.holdTime).toBe(0);
    player.x = 140;
    for (let i = 0; i < 179; i++) updateMission(world, STEP);
    expect(mission.phase).toBe('INTEL');
    updateMission(world, STEP);
    expect(mission.phase).toBe('EXTRACT');
    expect(mission.holdTime).toBe(1.5);
    player.x = extraction.x;
    updateMission(world, STEP);
    expect(mission.phase).toBe('COMPLETE');
    const endedAt = mission.elapsed;
    updateMission(world, 10);
    expect(mission.elapsed).toBe(endedAt);
  });

  it('resets progress on departure, movement intent, residual speed, and grabbing a guard', () => {
    const world = missionWorld({ player: makePlayer(intel) });
    const { player, mission } = world;
    for (const [disrupt, undo, moving] of [
      [() => { player.x = 141; }, () => { player.x = intel.x; }],
      [() => {}, () => {}, true],
      [() => { player.speed = 16; }, () => { player.speed = 0; }],
      [() => { player.lunge = {}; }, () => { player.lunge = null; }],
    ]) {
      updateMission(world, 1);
      expect(mission.holdTime).toBe(1);
      disrupt();
      updateMission(world, STEP, moving);
      expect(mission.holdTime).toBe(0);
      undo();
    }
    updateMission(world, 1.49);
    expect(mission.phase).toBe('INTEL');
  });

  it('does not allow collecting intel through a wall even inside the radius', () => {
    const world = missionWorld({
      player: makePlayer({ x: 72 }),
      walls: [{ x: 88, y: -40, w: 4, h: 80 }],
    });
    updateMission(world, 2);
    expect(world.mission.holdTime).toBe(0);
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
    expect(missionEnded(world.mission)).toBe(true);
  });
});

describe('mission metrics', () => {
  it('counts live rounds and bullet kills, not blocked triggers or dry fires', () => {
    const guard = makeGuard({ x: 100 });
    const world = missionWorld({ player: makePlayer({ focus: 1 }), guards: [guard] });
    fireShot(world, 0, () => 0.5);
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.2);
    Object.assign(world.player, { ammo: 0, fireCooldown: 0 });
    fireShot(world, 0);
    expect(world.bodies).toMatchObject([{ x: 100, lethal: true }]);
    expect(world.guards).toHaveLength(0);
    expect(world.mission.metrics).toEqual({ detections: 0, kills: 1, shotsFired: 1, takedowns: 0 });
    expect(stealthRating(world.mission.metrics)).toBe('SHADOW');
  });

  it('counts completed nonlethal takedowns and creates an unconscious body without losing GHOST', () => {
    const guard = makeGuard({ x: 40 });
    const world = missionWorld({ guards: [guard] });
    expect(tryTakedown(world)).toBe(true);
    expect(world.mission.metrics.takedowns).toBe(0);
    updatePlayer(world, {}, CQC.duration);
    expect(world.bodies).toMatchObject([{ x: 40, lethal: false }]);
    expect(world.guards).toHaveLength(0);
    expect(world.mission.metrics).toEqual({ detections: 0, kills: 0, shotsFired: 0, takedowns: 1 });
    expect(stealthRating(world.mission.metrics)).toBe('GHOST');
  });

  it('creates a fresh mission, body list, and patrol routes on replay', () => {
    const viewport = { width: 800, height: 600 };
    const world = createScenario(viewport);
    world.mission.phase = 'COMPROMISED';
    world.mission.metrics.shotsFired = 4;
    world.bodies.push({ x: 200, y: 200 });
    world.guards[0].waypoints[0].wait = -1;
    const replay = createScenario(viewport);
    expect(replay.mission).toMatchObject({ phase: 'INTEL', elapsed: 0, holdTime: 0 });
    expect(replay.mission.metrics).toEqual({ detections: 0, kills: 0, shotsFired: 0, takedowns: 0 });
    expect(replay.bodies).toEqual([]);
    expect(replay.guards[0].waypoints[0].wait).toBeGreaterThan(0);
  });
});
