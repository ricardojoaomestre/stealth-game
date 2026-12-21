import { describe, expect, it } from 'vitest';
import { DOOR, GUARD, MOVEMENT } from '../config.js';
import { circleAabb, hasLineOfSight, isCirclePathClear } from '../core/math.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import {
  createDoors, doorAction, doorCandidate, doorFootprint, doorLeafPose, interactDoor, movementObstacles,
  solidObstacles, updateDoors,
} from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { fireShot, updateBullets, updatePlayer } from './playerSystem.js';
import { createSecurity, updateSecurity } from './securitySystem.js';
import { createVisibility } from './visibilitySystem.js';

const doorway = { id: 'gate', x: 0, y: -50, w: 12, h: 100, hinge: 'top' };
const frame = [{ x: 0, y: -500, w: 12, h: 450 }, { x: 0, y: 50, w: 12, h: 450 }];
const walking = { movement: { x: 1, y: 0, tilt: 1, silent: true }, aim: { kind: 'auto' } };

describe('interactive doors', () => {
  it.each([
    [{ x: 0, y: 0, w: 12, h: 100 }, { x: -54, y: 95 }, 'x'],
    [{ x: 0, y: 0, w: 100, h: 12 }, { x: 95, y: -54 }, 'y'],
  ])('reaches either orientation up to 54px from the nearest edge (%o)', (spec, position, axis) => {
    const [door] = createDoors([spec]);
    const player = makePlayer(position);
    const world = makeWorld({ player, doors: [door] });
    expect(doorCandidate(world)).toBe(door);
    expect(interactDoor(world)).toBe(true);
    expect(door.isOpen).toBe(true);
    player[axis] -= 0.1;
    expect(doorCandidate(world)).toBeNull();
    expect(interactDoor(world)).toBe(false);
  });

  it('uses the same closed geometry for movement, bullets and all three sightlines', () => {
    const player = makePlayer({ x: -40, focus: 1 });
    const guard = makeGuard({ x: 138, angle: Math.PI, baseAngle: Math.PI });
    const security = createSecurity([{ x: 160, y: 18, minAngle: Math.PI, maxAngle: Math.PI }]);
    const world = makeWorld({ player, guards: [guard], security, doors: createDoors([doorway]), walls: frame });
    const visible = () => createVisibility(player, solidObstacles(world)).contains(guard);
    for (let i = 0; i < 80; i++) updatePlayer(world, walking, STEP);
    expect(player.x).toBeCloseTo(-player.radius);
    expect(visible()).toBe(false);
    updateGuards(world, STEP);
    updateSecurity(world, STEP);
    expect(guard.seesPlayer).toBe(false);
    expect(security.cameras[0].suspicion).toBe(0);
    player.focus = 1;
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.3);
    expect(world.guards).toHaveLength(1);
    expect(interactDoor(world)).toBe(true);
    expect(visible()).toBe(true);
    updateGuards(world, STEP);
    updateSecurity(world, STEP);
    expect(guard.seesPlayer).toBe(true);
    expect(security.cameras[0].suspicion).toBeGreaterThan(0);
    Object.assign(player, { fireCooldown: 0, focus: 1 });
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.3);
    expect(world.guards).toHaveLength(0);
    for (let i = 0; i < 90; i++) {
      updatePlayer(world, walking, STEP);
      updateDoors(world, STEP);
    }
    expect(player.x).toBeGreaterThan(doorway.w);
  });

  it('keeps every closed door slab in the obstacle list', () => {
    const [door] = createDoors([doorway]);
    const world = makeWorld({ doors: [door], walls: frame });
    expect(solidObstacles(world)).toContain(door);
    expect(solidObstacles(world).find(obstacle => obstacle === door)).toMatchObject({
      x: doorway.x, y: doorway.y, w: doorway.w, h: doorway.h,
    });
    door.isOpen = true;
    expect(solidObstacles(world)).not.toContain(door);
    expect(solidObstacles(world)).toContainEqual({ x: 0, y: -50, w: 100, h: 12 });
    expect(hasLineOfSight(55, -65, 55, -25, solidObstacles(world))).toBe(false);
  });

  it.each([
    [{ x: 10, y: 20, w: 60, h: 12, hinge: 'left' }, { x: 10, y: 20, w: 12, h: 60 }],
    [{ x: 10, y: 20, w: 12, h: 60, hinge: 'top' }, { x: 10, y: 20, w: 60, h: 12 }],
  ])('matches both physical endpoint rectangles to the corners of the rendered panel (%o)', (spec, open) => {
    const [door] = createDoors([spec]);
    for (const [swing, expected] of [[0, spec], [1, open]]) {
      const { x, y, angle, box } = doorLeafPose(door, swing);
      const points = [box.x, box.x + box.w].flatMap(a => [box.y, box.y + box.h].map(b =>
        [x + a * Math.cos(angle) - b * Math.sin(angle), y + a * Math.sin(angle) + b * Math.cos(angle)]));
      expect(Math.min(...points.map(([px]) => px))).toBeCloseTo(expected.x, 8);
      expect(Math.min(...points.map(([, py]) => py))).toBeCloseTo(expected.y, 8);
      expect(Math.max(...points.map(([px]) => px))).toBeCloseTo(expected.x + expected.w, 8);
      expect(Math.max(...points.map(([, py]) => py))).toBeCloseTo(expected.y + expected.h, 8);
    }
  });

  it('blocks the player at the swung leaf and tracks the rotating panel mid-swing', () => {
    const [door] = createDoors([{ x: 0, y: 0, w: 60, h: 12, hinge: 'left', isOpen: true }]);
    const world = makeWorld({ doors: [door], player: makePlayer({ x: -40, y: 45 }) });
    for (let i = 0; i < 100; i++) updatePlayer(world, walking, STEP);
    expect(world.player.x).toBeCloseTo(-world.player.radius);
    interactDoor(world, door);
    updateDoors(world, DOOR.swingTime / 2);
    expect(door.swing).toBeCloseTo(0.5);
    expect(isCirclePathClear(31, 31, 41, 31, 1, movementObstacles(world))).toBe(false);
    expect(isCirclePathClear(31, -15, 41, -15, 1, movementObstacles(world))).toBe(true);
  });

  it('requires the matching reusable key, emits only running noise, and does not close onto an actor', () => {
    const player = makePlayer({ x: -40, keycards: new Set(['RED']), speed: MOVEMENT.silentWalkCap });
    const [door] = createDoors([{ ...doorway, locked: true, keyColor: 'CYAN' }]);
    const world = makeWorld({ player, doors: [door] });
    expect(doorCandidate(world)).toBe(door);
    expect(doorAction(world, door)).toBe('LOCKED');
    interactDoor(world);
    expect(door.isOpen).toBe(false);
    player.keycards.add('CYAN');
    expect(doorAction(world, door)).toBe('UNLOCK');
    interactDoor(world);
    updateDoors(world, DOOR.swingTime / 2);
    expect(door).toMatchObject({ isOpen: true, locked: false, unlockedByPlayer: true, swing: 0.5 });
    expect(world.ripples).toHaveLength(0);
    expect(player.keycards.has('CYAN')).toBe(true);
    Object.assign(player, { speed: MOVEMENT.silentWalkCap + 1, x: 4 });
    interactDoor(world);
    expect(door.isOpen).toBe(true);
    player.x = 40;
    interactDoor(world);
    expect(door.isOpen).toBe(false);
    expect(world.ripples[0].maxRadius).toBe(140);
  });

  it('lets guards open an ordinary door and close it 2.5 seconds after clearing the threshold', () => {
    const guard = makeGuard({ x: -52, waypoints: [{ x: 160, y: 0 }] });
    const [door] = createDoors([doorway]);
    const world = makeWorld({ player: makePlayer({ x: -1000 }), guards: [guard], doors: [door], walls: frame });
    for (let i = 0; i < 600 && guard.x < 125; i++) {
      updateGuards(world, STEP);
      updateDoors(world, STEP);
      if (!door.isOpen) expect(circleAabb(guard.x, guard.y, GUARD.radius, door)).toBeNull();
    }
    expect(guard.x).toBeGreaterThan(125);
    expect(door).toMatchObject({ isOpen: true, openedBy: guard });
    const remaining = door.closeIn;
    updateDoors(world, remaining - STEP);
    expect(door.isOpen).toBe(true);
    updateDoors(world, STEP);
    expect(door.isOpen).toBe(false);
  });

  it.each([
    ['ALERT', false, -52, 160],
    ['ALERT', false, 90, -100],
    ['PATROL', true, -52, 160],
  ])('gives %s guards keycard clearance (facility alarm %s, starting at %s)', (state, alarmActive, start, goal) => {
    const target = { x: goal, y: 0, kind: 'alarm' };
    const guard = makeGuard({ x: start, state, target, waypoints: [target] });
    const [door] = createDoors([{ ...doorway, locked: true, keyColor: 'CYAN' }]);
    const player = makePlayer({ x: -1000 });
    const world = makeWorld({ player, guards: [guard], doors: [door], walls: frame, security: { alarmActive } });

    for (let i = 0; i < 650 && guard.x !== goal; i++) {
      updateGuards(world, STEP);
      updateDoors(world, STEP);
      expect(movementObstacles(world).some(wall => circleAabb(guard.x, guard.y, GUARD.radius - 1e-6, wall))).toBe(false);
      if (door.isOpen && circleAabb(guard.x, guard.y, GUARD.radius, door)) {
        expect(door.closeIn).toBe(DOOR.keycardCloseDelay);
      }
      if (door.isOpen && (start < goal ? guard.x > 125 : guard.x < -24)) break;
    }

    expect(start < goal ? guard.x > 125 : guard.x < -24).toBe(true);
    expect(door).toMatchObject({ isOpen: true, openedBy: guard, locked: false, unlockedByPlayer: false });
    const remaining = door.closeIn;
    updateDoors(world, remaining - STEP);
    expect(door.isOpen).toBe(true);
    player.x = 6;
    updateDoors(world, STEP * 2);
    expect(door.isOpen).toBe(true);
    player.x = 125;
    updateDoors(world, STEP);
    expect(door).toMatchObject({ isOpen: false, locked: true, openedBy: null });
  });

  it.each([
    ['PATROL', { locked: true, keyColor: 'CYAN' }],
    ['ALERT', { locked: true, keyColor: 'CYAN', manualOnly: true }],
    ['ALERT', { locked: true }],
  ])('does not override a restricted door for a %s guard (%o)', (state, spec) => {
    const target = { x: 160, y: 0, kind: 'alarm' };
    const guard = makeGuard({ x: -52, state, target, waypoints: [target] });
    const [door] = createDoors([{ ...doorway, ...spec }]);
    const world = makeWorld({ player: makePlayer({ x: -1000 }), guards: [guard], doors: [door], walls: frame });
    for (let i = 0; i < 300; i++) {
      updateGuards(world, STEP);
      updateDoors(world, STEP);
    }
    expect(door).toMatchObject({ isOpen: false, locked: true });
    expect(guard.x).toBeLessThan(door.x);
  });

  it('lets the player permanently unlock a temporarily bypassed door with the matching card', () => {
    const guard = makeGuard({ x: 160, state: 'ALERT' });
    const player = makePlayer({ x: -40, keycards: new Set(['CYAN']) });
    const [door] = createDoors([{ ...doorway, isOpen: true, keyColor: 'CYAN' }]);
    Object.assign(door, { openedBy: guard, closeIn: STEP });
    const world = makeWorld({ player, guards: [guard], doors: [door] });
    expect(doorAction(world, door)).toBe('UNLOCK');
    expect(interactDoor(world)).toBe(true);
    updateDoors(world, DOOR.keycardCloseDelay);
    expect(door).toMatchObject({ isOpen: true, locked: false, unlockedByPlayer: true, openedBy: null });
    interactDoor(world);
    expect(door).toMatchObject({ isOpen: false, locked: false });
    expect(doorAction(world, door)).toBe('OPEN');
    expect(doorFootprint(door)).toBe(door);
  });

  it('lets a player without a card follow a pursuing guard through before the gate re-locks', () => {
    const [door] = createDoors([{ ...doorway, locked: true, keyColor: 'CYAN' }]);
    const guard = makeGuard({ x: -55, state: 'ALERT', target: { x: 160, y: 0, kind: 'alarm' } });
    const player = makePlayer({ x: -120, keycards: new Set() });
    const world = makeWorld({ player, guards: [guard], doors: [door], walls: frame });
    for (let i = 0; i < 600; i++) {
      updatePlayer(world, walking, STEP);
      updateGuards(world, STEP);
      updateDoors(world, STEP);
      if (player.x > 28 && door.locked) break;
    }
    expect(player.x).toBeGreaterThan(28);
    expect(player.keycards.size).toBe(0);
    expect(door).toMatchObject({ isOpen: false, locked: true, unlockedByPlayer: false });
  });

  it('drops a guard’s card on elimination and never picks it up through a closed door', () => {
    const [door] = createDoors([doorway]);
    const guard = makeGuard({ x: 46, carriesKey: 'RED' });
    const player = makePlayer({ x: 90, angle: Math.PI, focus: 1 });
    const world = makeWorld({ doors: [door], player, guards: [guard] });
    fireShot(world, Math.PI, () => 0.5);
    updateBullets(world, 0.1);
    expect(world.keycards).toEqual([{ x: 46, y: 0, color: 'RED' }]);
    world.keycards[0].x = 13;
    player.x = -16;
    updateDoors(world, STEP);
    expect(player.keycards?.has('RED')).toBeFalsy();
    interactDoor(world);
    updateDoors(world, STEP);
    expect(player.keycards.has('RED')).toBe(true);
  });
});
