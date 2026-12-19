import { describe, expect, it } from 'vitest';
import { MOVEMENT } from '../config.js';
import { makeWorld, STEP } from '../test/fixtures.js';
import { updatePlayer } from './playerSystem.js';

const idle = { x: 0, y: 0, tilt: 0, silent: false };
const east = { ...idle, x: 1, tilt: 1 };
const diagonal = { ...east, x: Math.SQRT1_2, y: Math.SQRT1_2 };

function step(world, movement, aiming = false) {
  updatePlayer(world, { movement, aiming, aim: { kind: 'auto' } }, STEP);
}

describe('tactical movement', () => {
  it.each([
    ['keyboard run', diagonal, false, 155],
    ['silent walk', { ...diagonal, silent: true }, false, 78],
    ['aim walk', diagonal, true, 78 * 0.9],
    ['partial touch tilt', { ...east, tilt: 0.5 }, false, 77.5],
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

  it('crouches silently even at full stick extension and can run again after standing', () => {
    const world = makeWorld();
    world.player.crouched = true;
    for (let i = 0; i < 120; i++) step(world, east);
    expect(world.player.speed).toBe(MOVEMENT.crouchSpeed);
    expect(world.ripples).toHaveLength(0);

    world.player.crouched = false;
    for (let i = 0; i < 120; i++) step(world, east);
    expect(world.player.speed).toBe(MOVEMENT.maxRunSpeed);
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
