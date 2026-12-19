import { describe, expect, it } from 'vitest';
import { DOOR, GUARD, MOVEMENT } from '../config.js';
import { circleAabb } from '../core/math.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { createDoors, doorAction, doorCandidate, interactDoor, solidObstacles, updateDoors } from './doorSystem.js';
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
    for (let i = 0; i < 90; i++) updatePlayer(world, walking, STEP);
    expect(player.x).toBeGreaterThan(doorway.w);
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
    expect(door).toMatchObject({ isOpen: true, locked: false, swing: 0.5 });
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
    for (let i = 0; i < 300 && guard.x < 28.1; i++) {
      updateGuards(world, STEP);
      updateDoors(world, STEP);
      if (!door.isOpen) expect(circleAabb(guard.x, guard.y, GUARD.radius, door)).toBeNull();
    }
    expect(guard.x).toBeGreaterThan(28);
    expect(door).toMatchObject({ isOpen: true, openedBy: guard });
    const remaining = door.closeIn;
    updateDoors(world, remaining - STEP);
    expect(door.isOpen).toBe(true);
    updateDoors(world, STEP);
    expect(door.isOpen).toBe(false);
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
