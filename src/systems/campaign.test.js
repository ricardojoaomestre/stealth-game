import { describe, expect, it } from 'vitest';
import { GUARD, SECURITY } from '../config.js';
import { circleAabb } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import { LEVELS } from '../entities/levels/index.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { doorAction, interactDoor, solidObstacles, updateDoors } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { guardRoute } from './guardNavigation.js';
import { updateMission } from './missionSystem.js';
import { fireShot, updateBullets } from './playerSystem.js';

const viewport = { width: 844, height: 390 };
const route = (world, point) => guardRoute(world.player, point, solidObstacles(world)).at(-1);
const place = (world, position) => Object.assign(world.player, position);
const objective = (world, i) => world.mission.objectives[i];
const door = (world, id) => world.doors.find(door => door.id === id);
function finishHold(world, i) {
  const task = objective(world, i);
  expect(route(world, task)).toMatchObject({ x: task.x, y: task.y });
  place(world, task);
  updateMission(world, task.holdTime);
  expect(task.completed).toBe(true);
}

describe('escalating campaign', () => {
  it.each(LEVELS)('authors accessible light controls in $id and keeps their runtime state per attempt', level => {
    const world = createScenario(viewport, { level });
    const walls = solidObstacles(world);
    expect(world.lights.some(light => light.isOn && light.shootable)).toBe(true);
    expect(world.lightSwitches.length).toBeGreaterThan(0);
    for (const light of world.lights) {
      expect(walls.some(wall => circleAabb(light.x, light.y, 1, wall))).toBe(false);
    }
    for (const control of world.lightSwitches) {
      expect(walls.some(wall => circleAabb(control.x, control.y, 1, wall))).toBe(false);
      expect(control.targetLightIds.every(id =>
        world.lights.some(light => light.id === id && light.switchId === control.id))).toBe(true);
    }
    Object.assign(world.lights[0], { isOn: false, shootable: false, broken: true });
    world.lightSwitches[0].targetLightIds.length = 0;
    const replay = createScenario(viewport, { level });
    expect(replay.lights[0]).toMatchObject({ isOn: true, shootable: true, broken: false });
    expect(replay.lightSwitches[0].targetLightIds.length).toBeGreaterThan(0);
  });

  it('uses the intended guard ranges, camera ranges and device counts across the campaign', () => {
    for (const [index, level] of LEVELS.entries()) {
      const world = createScenario(viewport, { level });
      expect(world.doors.length).toBeGreaterThan(0);
      if (!world.tutorial) {
        expect(world.guards.every(guard => (guard.visionRange ?? GUARD.visionRange) >= 340 &&
          (guard.visionRange ?? GUARD.visionRange) <= 390)).toBe(true);
      }
      expect(world.security.cameras.every(camera => camera.range === SECURITY.camera.range)).toBe(true);
      if (index >= 4) {
        expect([world.guards.length, world.security.cameras.length, world.security.panels.length, world.mission.objectives.length])
          .toEqual([[4, 2, 2, 2], [5, 3, 2, 2], [6, 4, 3, 3]][index - 4]);
      }
    }
  });

  it('collects the desk card, opens Archives, downloads the files, and returns to extraction', () => {
    const world = createScenario(viewport, { level: LEVELS[4] });
    const card = world.keycards[0];
    place(world, { x: card.x, y: card.y - 20 });
    updateDoors(world, STEP);
    expect(world.player.keycards.has('YELLOW')).toBe(true);
    place(world, { x: 388, y: 301 });
    interactDoor(world);
    expect(route(world, objective(world, 1))).not.toMatchObject({ x: objective(world, 1).x, y: objective(world, 1).y });
    place(world, { x: 819, y: 437 });
    expect(doorAction(world, door(world, 'archives'))).toBe('UNLOCK');
    interactDoor(world);
    updateMission(world, STEP);
    expect(objective(world, 0).completed).toBe(true);
    finishHold(world, 1);
    expect(route(world, world.mission.extraction)).toMatchObject(world.mission.extraction);
    place(world, world.mission.extraction);
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('COMPLETE');
  });

  it('collects the lieutenant’s dropped Red card before unlocking the mainframe', () => {
    const world = createScenario(viewport, { level: LEVELS[5] });
    expect(world.player).toMatchObject({ ammo: 4, reserve: 0, coins: 2 });
    const lieutenant = world.guards.find(guard => guard.carriesKey === 'RED');
    place(world, { x: lieutenant.x + 55, y: lieutenant.y, focus: 1 });
    fireShot(world, Math.PI, () => 0.5);
    updateBullets(world, 0.1);
    place(world, { x: lieutenant.x + 20 });
    updateDoors(world, STEP);
    updateMission(world, STEP);
    expect(world.mission.completed.has('red-clearance')).toBe(true);
    place(world, { x: 936, y: 490 });
    interactDoor(world);
    expect(door(world, 'mainframe-access').isOpen).toBe(true);
    finishHold(world, 1);
    expect(world.mission.phase).toBe('EXTRACT');
  });

  it('physically gates Cyan clearance behind coolant and the prototype behind the core', () => {
    const world = createScenario(viewport, { level: LEVELS[6] });
    const [yellow, cyan] = world.keycards;
    place(world, { x: yellow.x, y: yellow.y - 20 });
    updateDoors(world, STEP);
    place(world, { x: 396, y: 475 });
    interactDoor(world);
    const cyanApproach = { x: cyan.x, y: cyan.y + 20 };
    expect(route(world, cyanApproach)).not.toMatchObject(cyanApproach);
    finishHold(world, 0);
    place(world, { x: 697, y: 280 });
    interactDoor(world);
    expect(route(world, cyanApproach)).toMatchObject(cyanApproach);
    place(world, cyanApproach);
    updateDoors(world, STEP);
    expect(world.player.keycards).toEqual(new Set(['YELLOW', 'CYAN']));
    place(world, { x: 934, y: 642 });
    interactDoor(world);
    expect(door(world, 'core-access').isOpen).toBe(true);
    expect(door(world, 'prototype-access').locked).toBe(true);
    finishHold(world, 1);
    place(world, { x: 1382, y: 345 });
    interactDoor(world);
    finishHold(world, 2);
    place(world, world.mission.extraction);
    updateMission(world, STEP);
    expect(world.mission.phase).toBe('COMPLETE');
  });
});

describe('long-range balance', () => {
  it('puts a head-on guard inside detection range before the player can land a lethal sniping shot', () => {
    const guard = makeGuard({ x: 350, angle: Math.PI, baseAngle: Math.PI });
    const world = makeWorld({ player: makePlayer({ focus: 1 }), guards: [guard] });
    updateGuards(world, STEP);
    expect(guard.seesPlayer).toBe(true);
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.5);
    expect(world.guards[0]).toMatchObject({ state: 'ALERT', stun: GUARD.grazeStun });
  });

  it('adds enough dispersion after 320px to miss across an open hall even at full focus', () => {
    const guard = makeGuard({ x: 420 });
    const world = makeWorld({ player: makePlayer({ focus: 1 }), guards: [guard] });
    fireShot(world, 0, () => 1);
    updateBullets(world, 0.6);
    expect(guard.stun).toBe(0);
    expect(world.bullets).toHaveLength(0);
  });
});
