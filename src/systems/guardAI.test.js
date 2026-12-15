import { describe, expect, it } from 'vitest';
import { GUARD, SOUND } from '../config.js';
import { circleAabb } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { emitSound } from './acoustics.js';
import { updateGuards } from './guardAI.js';

const hiddenPlayer = () => makePlayer({ x: -1000 });

describe('guard patrols', () => {
  it('accelerates, slows into a corner, scans while stopped, and continues', () => {
    const guard = makeGuard({ waypoints: [{ x: 100, y: 0, wait: 0.75 }, { x: 100, y: 100, wait: 0 }] });
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard] });
    updateGuards(world, STEP);
    const first = guard.x;
    updateGuards(world, STEP);
    expect(guard.x - first).toBeGreaterThan(first);
    for (let i = 0; i < 240 && guard.x < 99; i++) updateGuards(world, STEP);
    expect(guard.pace).toBeLessThan(GUARD.patrolSpeed / 2);
    for (let i = 0; i < 120 && guard.x < 100; i++) updateGuards(world, STEP);
    const arrivalAngle = guard.angle;
    for (let i = 0; i < 60; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 100, y: 0, pace: 0 });
    expect(guard.angle).toBeGreaterThan(arrivalAngle + 0.3);
    for (let i = 0; i < 60; i++) updateGuards(world, STEP);
    expect(guard.y).toBeGreaterThan(0);
  });

  it('visits every authored waypoint without touching walls', () => {
    const world = createScenario({ width: 800, height: 600 });
    world.player = hiddenPlayer();
    const visited = world.guards.map(() => new Set());
    const collisions = [];
    for (let i = 0; i < 18 / STEP; i++) {
      updateGuards(world, STEP);
      world.guards.forEach((guard, index) => {
        guard.waypoints.forEach((point, waypoint) => {
          if (guard.x === point.x && guard.y === point.y) visited[index].add(waypoint);
        });
        if (world.walls.some(wall => circleAabb(guard.x, guard.y, GUARD.radius, wall))) collisions.push(index);
      });
    }
    expect(collisions).toEqual([]);
    expect(visited.map(set => set.size)).toEqual(world.guards.map(guard => guard.waypoints.length));
  });

  it.each(['coin', 'loud'])('rejoins the closest waypoint after investigating a %s', kind => {
    const guard = makeGuard({
      x: 150, y: 15,
      waypoints: [{ x: 0, y: 0, wait: 0 }, { x: 160, y: 0, wait: 0.25 }, { x: 200, y: 50, wait: 0 }],
    });
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard] });
    emitSound(world, 170, 15, SOUND[kind], kind);
    for (let i = 0; i < 540 && guard.distraction?.phase !== 'return'; i++) updateGuards(world, STEP);
    expect(guard.distraction?.route.at(-1)).toMatchObject({ x: 160, y: 0 });
    const startY = guard.y;
    updateGuards(world, STEP);
    expect(guard.y).toBeLessThan(startY);
    expect(guard.y).toBeGreaterThan(0);
    for (let i = 0; i < 240 && guard.state !== 'PATROL'; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 160, y: 0, state: 'PATROL' });
    for (let i = 0; i < 60; i++) updateGuards(world, STEP);
    expect(guard.x).toBeGreaterThan(160);
  });
});

describe('body discovery', () => {
  it.each([
    ['beyond 200px', { x: 201, y: 0 }, []],
    ['behind the guard', { x: -100, y: 0 }, []],
    ['behind a wall', { x: 100, y: 0 }, [{ x: 45, y: -50, w: 10, h: 100 }]],
  ])('does not see a body %s', (_, body, walls) => {
    const guard = makeGuard();
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard], bodies: [body], walls });
    updateGuards(world, STEP);
    expect(guard.state).toBe('PATROL');
  });

  it.each([true, false])('alerts on a visible body (lethal: %s), scans, and does not get stuck rediscovering it', lethal => {
    const guard = makeGuard({ waypoints: [{ x: 100, y: 0, wait: 0.5 }] });
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard], bodies: [{ x: 200, y: 0, lethal }] });
    updateGuards(world, STEP);
    expect(guard.state).toBe('ALERT');
    let maxAngle = 0;
    for (let i = 0; i < 100; i++) {
      updateGuards(world, STEP);
      maxAngle = Math.max(maxAngle, Math.abs(guard.angle));
    }
    expect(maxAngle).toBeGreaterThan(GUARD.sweepArc);
    expect(guard.x).toBe(0);
    for (let i = 0; i < 360; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 100, y: 0, bodyScan: 0, state: 'ALERT', alert: 0 });
  });
});
