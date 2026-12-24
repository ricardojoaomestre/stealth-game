import { describe, expect, it } from 'vitest';
import { LOOP, MOVEMENT, SOUND } from '../config.js';
import { makeGuard, makeWorld, STEP } from '../test/fixtures.js';
import { footstepRadius, updateFootsteps } from './acoustics.js';
import { updatePlayer } from './playerSystem.js';

const idle = { x: 0, y: 0, tilt: 0, silent: false };
const east = { ...idle, x: 1, tilt: 1 };
const diagonal = { ...east, x: Math.SQRT1_2, y: Math.SQRT1_2 };

function step(world, movement, aiming = false) {
  updatePlayer(world, { movement, aiming, aim: { kind: 'auto' } }, STEP);
}

describe('tactical movement', () => {
  it.each([
    ['keyboard run', diagonal, false, MOVEMENT.maxRunSpeed],
    ['silent walk', { ...diagonal, silent: true }, false, MOVEMENT.silentWalkCap],
    ['aim walk', diagonal, true, MOVEMENT.silentWalkCap * MOVEMENT.aimWalkScale],
    ['partial touch tilt', { ...east, tilt: 0.5 }, false, MOVEMENT.maxRunSpeed * 0.5],
  ])('ramps open-floor speed over the configured accel and decel windows for %s', (_, movement, aiming, cap) => {
    const world = makeWorld();
    const { player } = world;
    const accelSteps = Math.ceil(MOVEMENT.accelTime / STEP);
    const decelSteps = Math.ceil(MOVEMENT.decelTime / STEP);
    for (let i = 0; i < accelSteps; i++) step(world, movement, aiming);
    expect(player.speed).toBeCloseTo(cap, 8);
    expect(Math.hypot(player.x, player.y)).toBeGreaterThan(0);
    if (movement.y) {
      expect(player.x / player.y).toBeCloseTo(movement.x / movement.y, 8);
      expect(Math.hypot(player.vx, player.vy)).toBeCloseTo(player.speed, 8);
    }
    for (let i = 0; i < decelSteps; i++) step(world, idle, aiming);
    expect(player.speed).toBeCloseTo(0, 8);
    expect(player.vx).toBeCloseTo(0, 8);
    expect(player.vy).toBeCloseTo(0, 8);
  });

  it('clamps a long movement step so acceleration cannot skip the ramp', () => {
    const world = makeWorld();
    step(world, east);
    const afterOne = world.player.speed;
    const long = makeWorld();
    updatePlayer(long, { movement: east, aiming: false, aim: { kind: 'auto' } }, 1);
    expect(long.player.speed).toBeLessThan(MOVEMENT.maxRunSpeed);
    expect(long.player.speed).toBeCloseTo(MOVEMENT.maxRunSpeed * (LOOP.maxFrame / MOVEMENT.accelTime), 5);
    expect(afterOne).toBeLessThan(MOVEMENT.maxRunSpeed);
  });

  it('retains momentum when reversing direction', () => {
    const world = makeWorld();
    for (let i = 0; i < 60; i++) step(world, east);
    const before = world.player.vx;
    step(world, { ...east, x: -1 });
    expect(world.player.vx).toBeGreaterThan(0);
    expect(world.player.vx).toBeLessThan(before);
  });

  it('keeps walking below the noise threshold and switches between audible running and silent walking', () => {
    const world = makeWorld();
    const walk = { ...east, silent: true };
    for (let i = 0; i < 120; i++) step(world, walk);
    expect(world.player.speed).toBe(MOVEMENT.defaultWalkSpeed);
    expect(world.player.speed).toBe(SOUND.stepThreshold);
    expect(world.ripples).toHaveLength(0);

    for (let i = 0; i < 120; i++) step(world, east);
    expect(world.player.speed).toBe(MOVEMENT.maxRunSpeed);
    expect(MOVEMENT.maxRunSpeed / MOVEMENT.silentWalkCap).toBeCloseTo(MOVEMENT.sprintScale, 8);
    expect(world.ripples.length).toBeGreaterThan(0);
    expect(world.ripples[0].kind).toBe('step');
    world.ripples.length = 0;
    step(world, walk);
    expect(world.player.speed).toBe(MOVEMENT.defaultWalkSpeed);
    expect(footstepRadius(world.player)).toBe(0);
    expect(world.ripples).toHaveLength(0);
  });

  it('uses the exact live footstep radius for hearing immediately above the walk cap', () => {
    const world = makeWorld();
    const { player } = world;
    player.speed = MOVEMENT.silentWalkCap;
    expect(footstepRadius(player)).toBe(0);
    updateFootsteps(world, STEP);
    expect(world.ripples).toEqual([]);

    player.speed += 0.1;
    const radius = footstepRadius(player);
    expect(radius).toBeGreaterThan(SOUND.stepMin);
    const listener = makeGuard({ x: radius }), outOfRange = makeGuard({ x: radius + 0.1 });
    world.guards.push(listener, outOfRange);
    updateFootsteps(world, STEP);
    expect(world.ripples[0].maxRadius).toBe(radius);
    expect(listener.suspicion).toBeGreaterThan(0);
    expect(outOfRange.suspicion).toBe(0);

    player.speed = MOVEMENT.maxRunSpeed;
    expect(footstepRadius(player)).toBe(SOUND.stepMax);
    player.draggedBody = {};
    expect(footstepRadius(player)).toBe(0);
  });

  it('detects corner cover without applying movement or changing the player hitbox', () => {
    const world = makeWorld({ walls: [{ x: -16, y: 20, w: 104, h: 20 }] });
    const { x, y, radius } = world.player;
    step(world, idle);
    expect(world.peekCandidate).toEqual({ x: -26, y: 0 });
    expect(world.player).toMatchObject({ x, y, radius });
  });

  it('moves without snapping to the walking direction for very small stick tilts', () => {
    const world = makeWorld();
    step(world, { ...idle, y: -1, tilt: 0.08 });
    expect(world.player.y).toBeLessThan(0);
    expect(world.player.angle).toBe(0);

    step(world, { ...idle, y: -1, tilt: 0.2 });
    expect(world.player.angle).toBeLessThan(0);
  });
});
