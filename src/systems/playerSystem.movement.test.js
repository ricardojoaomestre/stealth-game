import { describe, expect, it } from 'vitest';
import { MOVEMENT, SOUND } from '../config.js';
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
    ['keyboard run', diagonal, false, 175],
    ['silent walk', { ...diagonal, silent: true }, false, MOVEMENT.silentWalkCap],
    ['aim walk', diagonal, true, MOVEMENT.silentWalkCap * MOVEMENT.aimWalkScale],
    ['partial touch tilt', { ...east, tilt: 0.5 }, false, 87.5],
  ])('matches the open-floor acceleration and release for %s', (_, movement, aiming, cap) => {
    const world = makeWorld();
    const { player } = world;
    let speed = 0;
    let distance = 0;
    for (let i = 0; i < 180; i++) {
      const active = i < 120;
      const drag = Math.exp(-(active ? 7 : 15) * STEP);
      step(world, active ? movement : idle, aiming);
      speed = Math.min(cap, (speed + (active ? 1300 * movement.tilt * STEP : 0)) * drag);
      distance += speed * STEP;
      expect(player.speed).toBeCloseTo(speed, 8);
      expect(player.x).toBeCloseTo(distance * movement.x, 8);
      expect(player.y).toBeCloseTo(distance * movement.y, 8);
      if (i === 119) expect(player.speed).toBeCloseTo(cap, 8);
    }
  });

  it('retains momentum when reversing direction', () => {
    const world = makeWorld();
    for (let i = 0; i < 60; i++) step(world, east);
    const before = world.player.vx;
    step(world, { ...east, x: -1 });
    expect(world.player.vx).toBeCloseTo((before - 1300 * STEP) * Math.exp(-7 * STEP), 8);
    expect(world.player.vx).toBeGreaterThan(0);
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
    expect(world.ripples.length).toBeGreaterThan(0);
    world.ripples.length = 0;
    step(world, walk);
    expect(world.player.speed).toBe(MOVEMENT.defaultWalkSpeed);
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
