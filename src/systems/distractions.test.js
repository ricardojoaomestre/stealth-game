import { describe, expect, it, vi } from 'vitest';
import { DISTRACTION, GUARD, SOUND } from '../config.js';
import { circleAabb } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import level1 from '../entities/levels/level1.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { emitSound } from './acoustics.js';
import { coinTrajectory, throwCoin, updateDistractions } from './distractions.js';
import { updateGuards } from './guardAI.js';
import { tryTakedown, updateCqcCandidate } from './playerSystem.js';

const view = { x: 0, y: 0 };
const facing = { kind: 'auto' };
const pointer = (x, y) => ({ kind: 'pointer', x, y });

describe('distraction flight', () => {
  it('spends three coins per scenario and clears in-flight coins on reset', () => {
    const viewport = { width: 400, height: 800 };
    const world = createScenario(viewport, { level: level1 });
    for (let i = 0; i < 3; i++) expect(throwCoin(world, facing, view)).toBe(true);
    expect(throwCoin(world, facing, view)).toBe(false);
    expect(world.player.coins).toBe(0);
    expect(world.coins).toHaveLength(3);
    expect(coinTrajectory(world, pointer(280, 0), view)).toEqual([]);
    const reset = createScenario(viewport, { level: level1 });
    expect(reset.player.coins).toBe(3);
    expect(reset.coins).toHaveLength(0);
  });

  it.each([
    ['clamps a distant pointer in world coordinates', pointer(680, 0), { x: -180, y: 0 }, 280, 0],
    ['lands at a nearby pointer', pointer(35, 40), { x: -20, y: -65 }, 15, -25],
    ['lands under the pointer at compact zoom', pointer(108, 36), { x: -50, y: -25, zoom: 0.72 }, 100, 25],
    ['uses the current facing angle when idle', facing, view, 0, 220],
    ['uses the right stick angle independently of facing', { kind: 'angle', angle: Math.PI }, view, -220, 0],
  ])('%s', (_, aim, camera, x, y) => {
    const world = makeWorld({ player: makePlayer({ angle: Math.PI / 2 }) });
    const clink = vi.fn();
    throwCoin(world, aim, camera);
    updateDistractions(world, DISTRACTION.flightTime - STEP, clink);
    expect(world.ripples).toHaveLength(0);
    expect(clink).not.toHaveBeenCalled();
    updateDistractions(world, STEP, clink);
    updateDistractions(world, STEP, clink);
    expect(world.coins).toHaveLength(0);
    expect(world.ripples).toHaveLength(1);
    expect(world.ripples[0].maxRadius).toBe(180);
    expect(world.ripples[0].x).toBeCloseTo(x);
    expect(world.ripples[0].y).toBeCloseTo(y);
    expect(clink).toHaveBeenCalledOnce();
  });

  it('reflects the normal velocity at half speed, preserving the tangent', () => {
    const wall = { x: 100, y: -100, w: 2, h: 250 };
    const world = makeWorld({ walls: [wall] });
    const aim = pointer(200, 80);
    const preview = coinTrajectory(world, aim, view);
    expect(preview).toHaveLength(3);
    expect(preview[1].x).toBeCloseTo(97);
    throwCoin(world, aim, view);
    for (let i = 0; i < 54; i++) updateDistractions(world, STEP);
    expect(world.ripples[0].x).toBeCloseTo(97 - (200 - 97) * 0.5);
    expect(world.ripples[0].y).toBeCloseTo(80);
    expect(world.ripples[0].x).toBeCloseTo(preview.at(-1).x);
    expect(world.ripples[0].y).toBeCloseTo(preview.at(-1).y);
  });

  it('only previews an active aim and does not spend a coin to show it', () => {
    const world = makeWorld();
    expect(coinTrajectory(world, facing, view)).toEqual([]);
    expect(coinTrajectory(world, pointer(140, 0), view).at(-1)).toEqual({ x: 140, y: 0 });
    expect(world.player.coins).toBe(DISTRACTION.coins);
    expect(world.coins).toHaveLength(0);
  });

  it('sweeps rounded wall corners and bounces out diagonally', () => {
    const world = makeWorld({ walls: [{ x: 100, y: 100, w: 20, h: 20 }] });
    const aim = pointer(160, 160);
    const preview = coinTrajectory(world, aim, view);
    expect(preview).toHaveLength(3);
    expect(preview[1].x).toBeCloseTo(100 - DISTRACTION.radius / Math.sqrt(2));
    throwCoin(world, aim, view);
    updateDistractions(world, DISTRACTION.flightTime);
    expect(world.ripples[0].x).toBeCloseTo(preview.at(-1).x);
    expect(world.ripples[0].y).toBeCloseTo(preview.at(-1).y);
    expect(world.ripples[0].x).toBeLessThan(80);
  });
});

describe('guard distraction', () => {
  it('lures patrols and adds suspicion to already suspicious guards within earshot', () => {
    const inRange = makeGuard({ x: 220, y: 180 });
    const suspicious = makeGuard({ x: 220, y: 120, state: 'SUSPICIOUS', suspicion: 0.4 });
    const alert = makeGuard({ x: 220, state: 'ALERT', suspicion: 1, target: { x: 50, y: 10, kind: 'player' } });
    const guards = [
      inRange,
      makeGuard({ x: 220, y: 181 }),
      suspicious,
      alert,
      makeGuard({ x: 220, stun: 1 }),
    ];
    const world = makeWorld({ guards });
    throwCoin(world, facing, view);
    updateDistractions(world, DISTRACTION.flightTime);
    expect(inRange.state).toBe('SUSPICIOUS');
    expect(inRange.suspicion).toBeCloseTo(0.45);
    expect(inRange.target.x).toBeCloseTo(220);
    expect(inRange.target.y).toBeCloseTo(0);
    expect(suspicious.suspicion).toBeGreaterThan(0.85);
    expect(alert.target).toEqual({ x: 50, y: 10, kind: 'player' });
    expect(guards.filter(guard => guard.target?.kind === 'coin')).toEqual([inRange, suspicious]);
  });

  it('routes around walls, scans for 3.5 seconds after arriving, then walks back', () => {
    const guard = makeGuard({ x: 20, angle: -Math.PI / 2 });
    const wall = { x: 70, y: -40, w: 20, h: 80 };
    const world = makeWorld({ player: makePlayer({ x: -1000 }), guards: [guard], walls: [wall] });
    emitSound(world, 130, 0, SOUND.coin, 'coin');
    for (let i = 0; i < 850 && !guard.response?.scanTime; i++) {
      updateGuards(world, STEP);
      expect(circleAabb(guard.x, guard.y, GUARD.radius, wall)).toBeNull();
    }
    expect(guard).toMatchObject({ x: 130, y: 0 });
    expect(guard.response.scanTime).toBeLessThanOrEqual(STEP);
    const arrivalAngle = guard.angle;
    for (let i = 0; i < 419; i++) updateGuards(world, STEP);
    expect(guard.state).toBe('SUSPICIOUS');
    expect(Math.abs(guard.angle - arrivalAngle)).toBeGreaterThan(0.01);
    expect(guard).toMatchObject({ x: 130, y: 0 });
    updateGuards(world, STEP);
    expect(guard.state).toBe('PATROL');
    for (let i = 0; i < 750 && guard.patrol?.route; i++) {
      updateGuards(world, STEP);
      expect(circleAabb(guard.x, guard.y, GUARD.radius, wall)).toBeNull();
    }
    expect(guard).toMatchObject({ x: 20, y: 0, state: 'PATROL' });
  });

  it('approaches a coin that lands too close to a wall to stand on', () => {
    const guard = makeGuard({ x: 20 });
    const wall = { x: 100, y: -50, w: 20, h: 100 };
    const world = makeWorld({ guards: [guard], walls: [wall], player: makePlayer({ x: -1000 }) });
    emitSound(world, 97, 0, SOUND.coin, 'coin');
    for (let i = 0; i < 360 && !guard.response?.scanTime; i++) updateGuards(world, STEP);
    expect(guard.response.scanTime).toBeGreaterThan(0);
    expect(guard.x).toBeCloseTo(84, 0);
    expect(circleAabb(guard.x, guard.y, GUARD.radius, wall)).toBeNull();
  });

  it('leaves a rear takedown opening while a guard investigates a lure', () => {
    const guard = makeGuard({ x: 100 });
    const world = makeWorld({ player: makePlayer({ x: 44, speed: 88 }), guards: [guard] });
    emitSound(world, 160, 0, SOUND.coin, 'coin');
    for (let i = 0; i < 10; i++) {
      world.player.x += world.player.speed * STEP;
      updateGuards(world, STEP);
      expect(guard.seesPlayer).toBe(false);
    }
    expect(guard).toMatchObject({ state: 'SUSPICIOUS', seesPlayer: false });
    updateCqcCandidate(world);
    expect(world.cqcCandidate).toBe(guard);
    expect(tryTakedown(world)).toBe(true);
  });

  it('abandons the lure if the guard spots the player', () => {
    const guard = makeGuard();
    const world = makeWorld({ guards: [guard], player: makePlayer({ x: 100 }) });
    emitSound(world, 150, 0, SOUND.coin, 'coin');
    for (let i = 0; i < 65; i++) updateGuards(world, STEP);
    expect(guard.state).toBe('ALERT');
    expect(guard.target).toEqual({ x: 100, y: 0, kind: 'player' });
  });

  it('escalates on repeated noises, moves to the newest clue, and returns to its post', () => {
    const guard = makeGuard({ x: 40 });
    const world = makeWorld({ guards: [guard], player: makePlayer({ x: -1000 }) });
    emitSound(world, 100, 0, SOUND.coin, 'coin');
    updateGuards(world, 0.2);
    emitSound(world, 125, 0, SOUND.stepMax, 'step');
    expect(guard.state).toBe('ALERT');
    expect(guard.suspicion).toBe(1);
    for (let i = 0; i < 240 && !guard.response?.scanTime; i++) updateGuards(world, STEP);
    expect(guard.x).toBe(125);
    for (let i = 0; i < 1600; i++) updateGuards(world, STEP);
    expect(guard).toMatchObject({ x: 40, y: 0, state: 'PATROL' });
  });
});
