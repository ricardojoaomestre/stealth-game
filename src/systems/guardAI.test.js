import { describe, expect, it } from 'vitest';
import { GUARD, SOUND, WEAPON } from '../config.js';
import { circleAabb } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import { LEVELS } from '../entities/levels/index.js';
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
    expect(guard.patrol.wait).toBe(1.75);
    const arrivalAngle = guard.angle;
    for (let i = 0; i < 156; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 100, y: 0, pace: 0 });
    expect(guard.angle).toBeGreaterThan(arrivalAngle + 0.3);
    for (let i = 0; i < 60; i++) updateGuards(world, STEP);
    expect(guard.y).toBeGreaterThan(0);
  });

  it.each(LEVELS)('visits every authored waypoint in $id without touching walls', level => {
    const world = createScenario({ width: 800, height: 600 }, { level });
    world.player = hiddenPlayer();
    const visited = world.guards.map(() => new Set());
    const collisions = [];
    for (let i = 0; i < 36 / STEP; i++) {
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

  it.each(['coin', 'loud'])('rejoins the closest waypoint after responding to a %s', kind => {
    const guard = makeGuard({
      x: 150, y: 15,
      waypoints: [{ x: 0, y: 0, wait: 0 }, { x: 160, y: 0, wait: 0.25 }, { x: 200, y: 50, wait: 0 }],
    });
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard] });
    emitSound(world, 170, 15, kind === 'loud' ? WEAPON.loud.sound : SOUND.coin, kind);
    for (let i = 0; i < 1300 && guard.state !== 'PATROL'; i++) updateGuards(world, STEP);
    expect(guard.patrol?.route.at(-1)).toMatchObject({ x: 160, y: 0 });
    const startY = guard.y;
    updateGuards(world, STEP);
    expect(guard.y).toBeLessThan(startY);
    expect(guard.y).toBeGreaterThan(0);
    for (let i = 0; i < 240 && guard.patrol.route; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 160, y: 0, state: 'PATROL' });
    for (let i = 0; i < 180; i++) updateGuards(world, STEP);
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

  it.each([true, false])('investigates a visible body (lethal: %s) without rediscovering it', lethal => {
    const guard = makeGuard({ waypoints: [{ x: 100, y: 0, wait: 0.5 }] });
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard], bodies: [{ x: 200, y: 0, lethal }] });
    updateGuards(world, STEP);
    expect(guard.state).toBe('SUSPICIOUS');
    expect(guard.target).toEqual({ x: 200, y: 0, kind: 'body' });
    for (let i = 0; i < 540 && guard.response?.route.length; i++) updateGuards(world, STEP);
    expect(guard.x).toBe(200);
    let maxAngle = 0;
    for (let i = 0; i < 120; i++) {
      updateGuards(world, STEP);
      maxAngle = Math.max(maxAngle, Math.abs(guard.angle));
    }
    expect(maxAngle).toBeGreaterThan(GUARD.sweepArc / 2);
    expect(guard.x).toBe(200);
    for (let i = 0; i < 720; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 100, y: 0, state: 'PATROL', suspicion: 0 });
  });
});

describe('graduated detection', () => {
  const steps = (world, seconds) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) updateGuards(world, STEP);
  };

  it.each([
    ['dry', SOUND.dry],
    ['impact', SOUND.impact],
    ['step', SOUND.stepMax],
    ['suppressed', WEAPON.suppressed.sound],
  ])('adds proximity-weighted suspicion for %s without hearing beyond its radius', (kind, radius) => {
    const guards = [makeGuard(), makeGuard({ x: radius }), makeGuard({ x: radius + 1 })];
    emitSound(makeWorld({ guards }), 0, 0, radius, kind);
    const [farGain, nearGain] = SOUND.suspicion[kind];
    expect(guards[0]).toMatchObject({ suspicion: nearGain, state: 'SUSPICIOUS' });
    expect(guards[1]).toMatchObject({ suspicion: farGain, state: 'SUSPICIOUS' });
    expect(guards[2]).toMatchObject({ suspicion: 0, state: 'PATROL' });
  });

  it('fills across thresholds with close exposure and slower exposure near the range limit', () => {
    const guard = makeGuard();
    const world = makeWorld({ player: makePlayer({ x: 32 }), guards: [guard] });
    steps(world, 0.1);
    expect(guard.suspicion).toBeCloseTo(0.1 / GUARD.closeDetectionTime);
    expect(guard.state).toBe('PATROL');
    steps(world, 0.1);
    expect(guard.state).toBe('SUSPICIOUS');
    steps(world, 0.35);
    expect(guard).toMatchObject({ state: 'ALERT', suspicion: 1 });

    const distant = makeGuard();
    const other = makeWorld({ player: makePlayer({ x: GUARD.visionRange }), guards: [distant] });
    steps(other, 0.3);
    expect(distant.suspicion).toBeCloseTo(0.3 / GUARD.edgeDetectionTime);
    expect(distant.state).toBe('PATROL');
    steps(other, 0.75);
    expect(distant.state).toBe('SUSPICIOUS');
    steps(other, 0.17);
    expect(distant.state).toBe('ALERT');
  });

  it('decays partial exposure when a wall breaks line of sight', () => {
    const guard = makeGuard();
    const world = makeWorld({ player: makePlayer({ x: 55 }), guards: [guard] });
    steps(world, 0.1);
    const initial = guard.suspicion;
    world.walls = [{ x: 35, y: -50, w: 10, h: 100 }];
    steps(world, 0.25);
    expect(guard.suspicion).toBeCloseTo(initial - 0.25 * GUARD.suspicionDecay);
    expect(guard.seesPlayer).toBe(false);
  });

  it('uses the last sighting after breaking contact, sweeps it for four seconds, then de-escalates', () => {
    const guard = makeGuard();
    const world = makeWorld({ player: makePlayer({ x: 100 }), guards: [guard] });
    steps(world, 1);
    expect(guard.state).toBe('ALERT');
    world.player.x = 150;
    steps(world, STEP);
    expect(guard.target).toMatchObject({ x: 150, y: 0, kind: 'player' });
    world.player.y = -150;
    for (let i = 0; i < 240 && !guard.response?.scanTime; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 150, y: 0, state: 'ALERT', suspicion: 1, seesPlayer: false });
    // Keep the player out of the search sweep.
    world.player.x = -1000;
    steps(world, GUARD.searchDuration - 2 * STEP);
    expect(guard.state).toBe('ALERT');
    steps(world, 2 * STEP);
    expect(guard.state).toBe('SUSPICIOUS');
    steps(world, 6);
    expect(guard.state).toBe('PATROL');
  });

  it('moves at the configured patrol, investigation, and pursuit speeds on clear routes', () => {
    const make = () => makeWorld({ guards: [makeGuard({ waypoints: [{ x: 300, y: 0 }] })], player: hiddenPlayer() });
    const patrol = make();
    const suspicious = make();
    const pursuit = make();
    emitSound(suspicious, SOUND.coin, 0, SOUND.coin, 'coin');
    emitSound(pursuit, SOUND.coin, 0, SOUND.coin, 'loud');
    [patrol, suspicious, pursuit].forEach(world => steps(world, 0.7));
    const pace = world => world.guards[0].pace;
    for (const [world, speed] of [[patrol, 75], [suspicious, 55], [pursuit, 135]]) {
      expect(pace(world)).toBeCloseTo(speed * (1 - Math.exp(-GUARD.paceDamping * 0.7)));
    }
  });
});
