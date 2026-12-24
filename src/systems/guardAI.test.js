import { describe, expect, it } from 'vitest';
import { CQC, GUARD, GUARD_FOOTSTEP, SOUND, WEAPON } from '../config.js';
import { angleDiff, circleAabb, TAU } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import { LEVELS } from '../entities/levels/index.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { emitSound } from './acoustics.js';
import { movementObstacles, updateDoors } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { updateCqcCandidate } from './playerSystem.js';

const hiddenPlayer = () => makePlayer({ x: -1000 });

describe('guard patrols', () => {
  it('accelerates, slows into a corner, scans while stopped, and continues', () => {
    const guard = makeGuard({ waypoints: [{ x: 100, y: 0, wait: 0.75 }, { x: 100, y: 100, wait: 0 }] });
    const world = makeWorld({ player: hiddenPlayer(), guards: [guard] });
    updateGuards(world, STEP);
    const first = guard.x;
    updateGuards(world, STEP);
    expect(guard.x - first).toBeGreaterThan(first);
    for (let i = 0; i < 420 && guard.x < 99; i++) updateGuards(world, STEP);
    expect(guard.pace).toBeLessThan(GUARD.patrolSpeed / 2);
    for (let i = 0; i < 120 && guard.x < 100; i++) updateGuards(world, STEP);
    expect(guard.patrol.wait).toBe(3.25);
    const arrivalAngle = guard.angle;
    for (let i = 0; i < 156; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 100, y: 0, pace: 0 });
    expect(guard.angle).toBeGreaterThan(arrivalAngle + 0.3);
    for (let i = 0; i < 260; i++) updateGuards(world, STEP);
    expect(guard.y).toBeGreaterThan(0);
  });

  it.each(LEVELS)('visits every authored waypoint in $id without touching walls', level => {
    const world = createScenario({ width: 800, height: 600 }, { level });
    world.player = hiddenPlayer();
    const visited = world.guards.map(() => new Set());
    const collisions = [];
    for (let i = 0; i < 60 / STEP; i++) {
      updateGuards(world, STEP);
      updateDoors(world, STEP);
      const obstacles = movementObstacles(world);
      world.guards.forEach((guard, index) => {
        guard.waypoints.forEach((point, waypoint) => {
          if (guard.x === point.x && guard.y === point.y) visited[index].add(waypoint);
        });
        if (obstacles.some(wall => circleAabb(guard.x, guard.y, GUARD.radius - 1e-6, wall))) collisions.push(index);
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
    for (let i = 0; i < 360; i++) updateGuards(world, STEP);
    expect(guard.x).toBeGreaterThan(160);
  });
});

describe('guard footstep echoes', () => {
  const seam = { x: 65, y: -70, w: 12, h: 140 };
  const patrol = (overrides = {}) => makeGuard({
    x: 120, angle: Math.PI / 2, waypoints: [{ x: 120, y: 180 }], ...overrides,
  });

  it('emits periodic visual-only footsteps toward the listener at a wall seam', () => {
    const guard = patrol();
    const world = makeWorld({ walls: [seam], guards: [guard] });
    updateGuards(world, STEP);
    const [first] = world.guardFootsteps;
    expect(first).toMatchObject({ guard, age: 0 });
    expect(first.x).toBeCloseTo(61);
    expect(Math.abs(first.heading)).toBeCloseTo(Math.PI, 2);
    expect(world.ripples).toHaveLength(0);
    expect(guard.suspicion).toBe(0);
    const emissions = new Set([first]);
    for (let i = 0; i < 165; i++) {
      updateGuards(world, STEP);
      world.guardFootsteps.forEach(echo => emissions.add(echo));
    }
    expect(emissions.size).toBeGreaterThan(1);
    expect(world.guardFootsteps).not.toContain(first);
  });

  it('echoes through a closed door but not an open door, including behind the player', () => {
    const door = { ...seam, isOpen: false, manualOnly: true };
    const world = makeWorld({ doors: [door], guards: [patrol()], player: makePlayer({ angle: Math.PI }) });
    updateGuards(world, STEP);
    expect(world.guardFootsteps).toHaveLength(1);
    door.isOpen = true;
    for (let elapsed = 0; elapsed <= GUARD_FOOTSTEP.lifetime; elapsed += STEP) updateGuards(world, STEP);
    expect(world.guardFootsteps).toHaveLength(0);
  });

  it.each([
    ['stationary', patrol({ waypoints: [] })],
    ['stunned', patrol({ stun: 1 })],
    ['out of range', patrol({ x: 231, waypoints: [{ x: 231, y: 180 }] })],
  ])('does not echo for a %s guard', (_, guard) => {
    const world = makeWorld({ walls: [seam], guards: [guard] });
    updateGuards(world, STEP);
    expect(world.guardFootsteps ?? []).toHaveLength(0);
  });
});

describe('body discovery', () => {
  it.each([
    ['beyond 240px', { x: 241, y: 0 }, []],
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
    for (let i = 0; i < 850 && guard.response?.route.length; i++) updateGuards(world, STEP);
    expect(guard.x).toBe(200);
    let maxAngle = 0;
    for (let i = 0; i < 120; i++) {
      updateGuards(world, STEP);
      maxAngle = Math.max(maxAngle, Math.abs(guard.angle));
    }
    expect(maxAngle).toBeGreaterThan(GUARD.sweepArc / 2);
    expect(guard.x).toBe(200);
    for (let i = 0; i < 950; i++) updateGuards(world, STEP);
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
    steps(world, 0.05);
    expect(guard.suspicion).toBeCloseTo(0.1 / GUARD.closeDetectionTime);
    expect(guard.state).toBe('PATROL');
    steps(world, 0.05);
    expect(guard.state).toBe('SUSPICIOUS');
    steps(world, 0.175);
    expect(guard).toMatchObject({ state: 'ALERT', suspicion: 1 });

    const distant = makeGuard();
    const other = makeWorld({ player: makePlayer({ x: GUARD.visionRange }), guards: [distant] });
    steps(other, 0.15);
    expect(distant.suspicion).toBeCloseTo(0.3 / GUARD.edgeDetectionTime);
    expect(distant.state).toBe('PATROL');
    steps(other, 0.375);
    expect(distant.state).toBe('SUSPICIOUS');
    steps(other, 0.1);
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
    for (let i = 0; i < 360 && !guard.response?.scanTime; i++) updateGuards(world, STEP);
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
    steps(pursuit, GUARD.alertReactTime);
    expect(pursuit.guards[0]).toMatchObject({ state: 'ALERT', pace: 0 });
    expect(pursuit.guards[0].x).toBe(0);
    [patrol, suspicious, pursuit].forEach(world => steps(world, 0.7));
    const pace = world => world.guards[0].pace;
    for (const [world, speed] of [[patrol, GUARD.patrolSpeed], [suspicious, GUARD.suspiciousSpeed], [pursuit, GUARD.pursuitSpeed]]) {
      expect(pace(world)).toBeCloseTo(speed * (1 - Math.exp(-GUARD.paceDamping * 0.7)));
    }
  });

  it('turns toward the threat during the alert reaction before chasing', () => {
    const guard = makeGuard({ angle: 0 });
    const world = makeWorld({ player: makePlayer({ x: 0, y: 80 }), guards: [guard] });
    emitSound(world, 0, 80, WEAPON.loud.sound, 'loud');
    expect(guard.state).toBe('ALERT');
    const start = guard.angle;
    for (let i = 0; i < Math.round(GUARD.alertReactTime / STEP) - 1; i++) updateGuards(world, STEP);
    expect(guard.x).toBe(0);
    expect(guard.y).toBe(0);
    expect(Math.abs(guard.angle - start)).toBeGreaterThan(0.2);
    expect(guard.alertReact).toBeGreaterThan(0);
    updateGuards(world, STEP);
    expect(guard.alertReact).toBe(0);
    updateGuards(world, STEP);
    expect(Math.hypot(guard.x, guard.y)).toBeGreaterThan(0);
  });

  it.each([['SUSPICIOUS', GUARD.investigateDuration], ['ALERT', GUARD.searchDuration]])(
    'sweeps all bearings at the target in %s, then reverses direction',
    (state, duration) => {
      const guard = makeGuard({ state, suspicion: 1, target: { x: 0, y: 0, kind: 'body' } });
      const world = makeWorld({ player: hiddenPlayer(), guards: [guard] });
      const bearings = new Set();
      for (let i = 0; i < duration / STEP; i++) {
        updateGuards(world, STEP);
        bearings.add(Math.floor(((guard.angle % TAU + TAU) % TAU) / (TAU / 8)));
        expect(guard).toMatchObject({ x: 0, y: 0 });
      }
      expect(bearings.size).toBe(8);
      const end = guard.angle;
      steps(world, 0.3);
      expect(guard.angle).toBeLessThan(end);
    },
  );

  it.each(['SUSPICIOUS', 'ALERT'])('turns a responding %s guard to nearby rear contact without snapping', state => {
    const guard = makeGuard({ state, suspicion: 0.5, target: { x: 0, y: 0, kind: 'body' } });
    const world = makeWorld({ player: makePlayer({ x: -55 }), guards: [guard] });
    updateGuards(world, STEP);
    expect(guard).toMatchObject({
      state, seesPlayer: true, target: { x: -55, y: 0, kind: 'player' },
    });
    expect(Math.abs(angleDiff(guard.angle, Math.PI))).toBeGreaterThan(0);
    expect(Math.abs(angleDiff(guard.angle, Math.PI))).toBeLessThan(Math.PI);
  });

  it.each([
    ['PATROL', -55, []],
    ['SUSPICIOUS', -56, []],
    ['ALERT', -55, [{ x: -32, y: -40, w: 8, h: 80 }]],
  ])('does not track rear contact for %s at x=%s if state, distance, or occlusion rules it out', (state, x, walls) => {
    const guard = makeGuard({ state, suspicion: 0.5, target: { x: 0, y: 0, kind: 'body' } });
    const world = makeWorld({ player: makePlayer({ x }), guards: [guard], walls });
    updateGuards(world, STEP);
    expect(guard.seesPlayer).toBe(false);
    expect(guard.state).toBe(state);
  });

  it('shouts once on entering ALERT and draws allies within 220px to the source', () => {
    const guard = makeGuard({ state: 'SUSPICIOUS', suspicion: 0.99, target: { x: 0, y: 0, kind: 'body' } });
    const ally = makeGuard({ x: 220 });
    const distant = makeGuard({ x: 221 });
    const world = makeWorld({ player: makePlayer({ x: 32 }), guards: [ally, guard, distant] });
    updateGuards(world, STEP);
    expect(world.ripples).toMatchObject([{ x: 0, y: 0, maxRadius: 220 }]);
    expect(ally).toMatchObject({ state: 'SUSPICIOUS', target: { x: 0, y: 0, kind: 'shout' } });
    expect(distant.state).toBe('PATROL');
    steps(world, 0.1);
    expect(world.ripples).toHaveLength(1);
    expect(ally.x).toBeLessThan(220);
  });
});

describe('guard peripheral vision', () => {
  const lamp = (x, y, radius, isOn = true) => ({ x, y, radius, isOn });

  it.each([
    [95, [], true, 0.64],
    [96, [], false, 0],
    [125, [lamp(0, 60, 67)], true, 3.2],
    [126, [lamp(0, 60, 67)], false, 0],
    [110, [lamp(0, 55, 60, false)], false, 0],
    [110, [lamp(0, 110, 30)], false, 0],
    [110, [lamp(0, 110, 30), lamp(0, 0, 30)], false, 0],
  ])('samples a stationary flank at %spx with lamps %j', (y, lights, seen, rate) => {
    const guard = makeGuard();
    const world = makeWorld({ player: makePlayer({ y }), guards: [guard], lights });
    updateGuards(world, STEP);
    expect(guard.seesPlayer).toBe(seen);
    expect(guard.suspicion).toBeCloseTo(rate * STEP, 8);
    if (seen) expect(guard.angle).toBeGreaterThan(0.1);
  });

  it('lets a closed door block flank detection and an open door restore it immediately', () => {
    const guard = makeGuard({ sweepArc: 0 });
    const door = { x: -40, y: 35, w: 80, h: 12, isOpen: false, manualOnly: true };
    const world = makeWorld({
      player: makePlayer({ y: 110 }), guards: [guard], doors: [door], lights: [lamp(0, 70, 120)],
    });
    updateGuards(world, STEP);
    expect(guard).toMatchObject({ suspicion: 0, seesPlayer: false });
    door.isOpen = true;
    updateGuards(world, STEP);
    expect(guard.seesPlayer).toBe(true);
    expect(guard.suspicion).toBeCloseTo(3.2 * STEP, 8);
  });

  it('does not boost flank range if a wall shadows only the guard', () => {
    const guard = makeGuard();
    const player = makePlayer({ y: 110 });
    const walls = [{ x: 20, y: 0, w: 10, h: 40 }];
    updateGuards(makeWorld({ guards: [guard], player, walls, lights: [lamp(50, 55, 100)] }), STEP);
    expect(player.isInShadow).toBe(false);
    expect(guard).toMatchObject({ suspicion: 0, seesPlayer: false });
  });

  it.each([[54, 88, false, true], [56, 88, true, false], [0, 175, true, false]])(
    'samples a rear approach offset %s° at %spx/s and keeps the CQC wedge in sync',
    (offset, speed, seen, takedown) => {
      const bearing = Math.PI - offset * Math.PI / 180;
      const guard = makeGuard({ sweepArc: 0 });
      const player = makePlayer({ x: 51.99 * Math.cos(bearing), y: 51.99 * Math.sin(bearing), speed });
      const world = makeWorld({ player, guards: [guard], lights: [lamp(0, 0, 100)] });
      updateGuards(world, STEP);
      updateCqcCandidate(world);
      expect(CQC.reach).toBe(52);
      expect(guard.seesPlayer).toBe(seen);
      expect(world.cqcCandidate).toBe(takedown ? guard : null);
    },
  );

  it('catches a player outside the authored cone only while lit, without proximity assistance', () => {
    const bearing = 0.54;
    const player = makePlayer({ x: 150 * Math.cos(bearing), y: 150 * Math.sin(bearing) });
    for (const lit of [false, true]) {
      const guard = makeGuard({ visionHalfAngle: 0.45 });
      updateGuards(makeWorld({ guards: [guard], player, lights: [lamp(player.x, player.y, 25, lit)] }), STEP);
      expect(guard.seesPlayer).toBe(lit);
    }
  });
});
