import { describe, expect, it } from 'vitest';
import { BODY_DRAG } from '../config.js';
import { circleAabb } from '../core/math.js';
import { makeGuard, makeWorld, STEP } from '../test/fixtures.js';
import { createDoors, interactDoor } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { createLighting, updateConcealment } from './lightingSystem.js';
import { environmentalAction, fireShot, interactEnvironment, updatePlayer } from './playerSystem.js';

const idle = { x: 0, y: 0, tilt: 0, silent: true };
const east = { x: 1, y: 0, tilt: 1, silent: false };
const tick = (world, movement = idle, peeking = false) =>
  updatePlayer(world, { movement, aiming: false, aim: { kind: 'auto' }, peeking }, STEP);

function setup(x = -40, overrides = {}) {
  const body = { x, y: 0, angle: 0, lethal: false };
  const world = makeWorld({ bodies: [body], ...overrides });
  return { world, player: world.player, body };
}

describe('body hauling', () => {
  it('only grabs bodies within 42px with line of sight', () => {
    const { world, body } = setup(42);
    expect(environmentalAction(world)).toEqual({ kind: 'DRAG', target: body });
    body.x += 0.01;
    expect(interactEnvironment(world)).toBe(false);
    body.x = 40;
    world.doors = createDoors([{ x: 17, y: -50, w: 6, h: 100 }]);
    expect(interactEnvironment(world)).toBe(false);
    world.doors[0].isOpen = true;
    expect(interactEnvironment(world)).toBe(true);
    expect(world.player.draggedBody).toBe(body);
  });

  it('immediately caps a sprint to a silent 68px/s haul and settles into a 24px trail', () => {
    const { world, player, body } = setup();
    player.vx = 160;
    expect(interactEnvironment(world)).toBe(true);
    for (let i = 0; i < 120; i++) {
      tick(world, east);
      expect(player.speed).toBeLessThanOrEqual(68);
    }
    expect(player.speed).toBeCloseTo(68);
    expect(player.x - body.x).toBeCloseTo(24);
    expect(body.dragMark.life).toBeGreaterThan(0);
    expect(world.ripples).toHaveLength(0);
    expect(interactEnvironment(world)).toBe(true);
    const droppedAt = body.x;
    for (let i = 0; i < 60; i++) tick(world, east);
    expect(body.x).toBe(droppedAt);
    expect(body.dragMark).toBeNull();
    expect(player.speed).toBeGreaterThan(68);
  });

  it('turns more slowly during a haul', () => {
    const dragging = setup().world, walking = setup().world;
    interactEnvironment(dragging);
    const north = { ...east, x: 0, y: -1 };
    tick(dragging, north);
    tick(walking, north);
    expect(Math.abs(dragging.player.angle)).toBeLessThan(Math.abs(walking.player.angle));
  });

  it.each(['fire', 'peek'])('drops the body before resolving %s', action => {
    const { world, player, body } = setup();
    expect(interactEnvironment(world, 'DRAG')).toBe(true);
    if (action === 'fire') {
      player.fireCooldown = 1;
      fireShot(world, Math.PI, () => 0.5);
      expect(world.bullets).toHaveLength(0);
    } else {
      tick(world, east, true);
    }
    expect(player.draggedBody).toBeNull();
    expect(body.x).toBe(-40);
  });

  it('does not pull a body through a wall when stepping away from an obstruction', () => {
    const wall = { x: -30, y: 13, w: 30, h: 100 };
    const { world, body, player } = setup(-40, { walls: [wall] });
    interactEnvironment(world);
    for (let i = 0; i < 130; i++) {
      const movement = i < 50 ? east : { ...east, x: 0, y: 1 };
      tick(world, movement);
      expect(circleAabb(body.x, body.y, BODY_DRAG.radius - 1e-6, wall)).toBeNull();
    }
    expect(player.y).toBeGreaterThan(30);
  });

  it('takes a body out of a lit pool and leaves it hidden from a patrol 100px away', () => {
    const { world, body, player } = setup(-24, {
      ...createLighting([{ id: 'pool', x: 0, y: 0, radius: 65 }]),
    });
    updateConcealment(world);
    expect(body.isInShadow).toBe(false);
    interactEnvironment(world);
    for (let i = 0; i < 215; i++) tick(world, east);
    interactEnvironment(world);
    const guard = makeGuard({ x: body.x - 100 });
    world.guards.push(guard);
    player.x = -1000;
    updateGuards(world, STEP);
    expect(body.isInShadow).toBe(true);
    expect(guard.seenBodies).toBeUndefined();
  });

  it('hauls through an open doorway and hides the dropped body after closing it', () => {
    const doors = createDoors([{ x: 68, y: -60, w: 16, h: 120, isOpen: true }]);
    const { world, body } = setup(-24, { doors });
    interactEnvironment(world);
    for (let i = 0; i < 235; i++) tick(world, east);
    expect(body.x).toBeGreaterThan(84 + BODY_DRAG.radius);
    interactEnvironment(world);
    expect(interactDoor(world, doors[0])).toBe(true);
    expect(doors[0].isOpen).toBe(false);

    world.player.x = -1000;
    const guard = makeGuard({ x: 24 });
    world.guards.push(guard);
    updateGuards(world, STEP);
    expect(guard.seenBodies).toBeUndefined();
    doors[0].isOpen = true;
    updateGuards(world, STEP);
    expect(guard.seenBodies.has(body)).toBe(true);
  });
});
