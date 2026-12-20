import { afterEach, describe, expect, it, vi } from 'vitest';
import { GUARD, LIGHTING } from '../config.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { createDoors, solidObstacles } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import {
  createLighting, createLightmap, drawEntityShadow, flipLightSwitch, lightSwitchCandidate, updateConcealment,
  updateLightSparks,
} from './lightingSystem.js';
import { fireShot, updateBullets } from './playerSystem.js';

const bulb = (x, y, overrides) => ({ id: 'bulb', x, y, radius: 140, ...overrides });
const divider = { x: 45, y: -100, w: 12, h: 200 };

function renderContext() {
  const gradient = () => ({ addColorStop: vi.fn() });
  const ctx = {
    fillStyle: '', globalCompositeOperation: 'source-over',
    createRadialGradient: vi.fn(gradient), createLinearGradient: vi.fn(gradient),
    clip: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(),
    translate: vi.fn(), rotate: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    quadraticCurveTo: vi.fn(), closePath: vi.fn(),
    fill: vi.fn(path => ({ path, mode: ctx.globalCompositeOperation, style: ctx.fillStyle })),
    fillRect: vi.fn(() => ({ mode: ctx.globalCompositeOperation, style: ctx.fillStyle })),
    save: vi.fn(), restore: vi.fn(() => { ctx.globalCompositeOperation = 'source-over'; }),
  };
  return ctx;
}

function lightmapFixture() {
  vi.stubGlobal('Path2D', class {
    points = [];
    moveTo(x, y) { this.lineTo(x, y); }
    lineTo(x, y) { this.points.push({ x, y }); }
    closePath() {}
    rect() {}
  });
  const layer = renderContext();
  const scene = renderContext();
  const canvas = { getContext: vi.fn(() => layer) };
  const document = { createElement: vi.fn(() => canvas) };
  const lightmap = createLightmap(document);
  const viewport = { width: 400, height: 400 };
  const sight = new Path2D();
  const mask = { sight, forward: [{ x: 0, y: 0 }, { x: 40, y: -30 }, { x: 40, y: 30 }], player: { x: 0, y: 0 } };
  lightmap.resize(viewport.width, viewport.height);
  const draw = (lights, walls, view = { x: -200, y: -200, zoom: 1 }) =>
    lightmap.draw(scene, lights, walls, mask, view, viewport);
  return { canvas, document, draw, layer, lightmap, scene, sight };
}

afterEach(() => vi.unstubAllGlobals());

describe('environmental lighting', () => {
  it('uses the same wall and door shadows for the rendered pool and for concealment', () => {
    const body = { x: 80, y: 0 };
    const world = makeWorld({
      player: makePlayer(body),
      bodies: [body],
      doors: createDoors([divider]),
      ...createLighting([bulb(0, 0)]),
    });
    const { draw, layer } = lightmapFixture();
    const sample = () => {
      const walls = solidObstacles(world);
      updateConcealment(world, walls);
      draw(world.lights, walls);
      return layer.fill.mock.lastCall[0].points.find(point => point.y === 0).x;
    };
    expect(sample()).toBeCloseTo(divider.x);
    expect(world.player.isInShadow && body.isInShadow).toBe(true);
    world.doors[0].isOpen = true;
    expect(sample()).toBeGreaterThan(world.player.x);
    expect(world.player.isInShadow || body.isInShadow).toBe(false);
    world.doors[0].isOpen = false;
    expect(sample()).toBeCloseTo(divider.x);
    world.doors[0].isOpen = true;
    world.walls.push(divider);
    expect(sample()).toBeCloseTo(divider.x);
    world.walls.splice(0, 1);
    expect(sample()).toBeGreaterThan(world.player.x);
  });

  it('reuses one canvas and clips all carve and tint passes to sight with the matching camera transform', () => {
    const { canvas, document, draw, layer, lightmap, scene, sight } = lightmapFixture();
    const { lights } = createLighting([bulb(0, 0), bulb(10, 10), bulb(20, 20, { isOn: false }), bulb(800, 800)]);
    draw(lights, [], { x: -100, y: -60, zoom: 2 });
    const fills = layer.fill.mock.results.map(result => result.value);
    expect(layer.fillRect.mock.results[0].value).toEqual({ mode: 'source-over', style: 'rgba(6, 8, 14, 0.92)' });
    expect(layer.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 200, 120);
    expect(layer.clip).toHaveBeenNthCalledWith(1, sight);
    expect(layer.clip).toHaveBeenNthCalledWith(2, expect.any(Path2D), 'evenodd');
    expect(layer.fill.mock.invocationCallOrder[0]).toBeGreaterThan(layer.clip.mock.invocationCallOrder[0]);
    expect(fills.map(({ mode }) => mode)).toEqual(['destination-out', 'destination-out', 'lighter', 'lighter']);
    expect(fills[0].path).toBe(fills[2].path);
    expect(fills[2].style.addColorStop).toHaveBeenCalledWith(0, 'rgba(255, 225, 165, 0.14)');
    expect(fills[2].style.addColorStop).toHaveBeenLastCalledWith(1, 'rgba(255, 225, 165, 0)');
    expect(scene.drawImage).toHaveBeenCalledWith(canvas, -100, -60, 200, 200);
    lightmap.resize(700, 300);
    draw(lights, []);
    expect(layer.fill.mock.calls[4][0]).toBe(fills[0].path);
    expect(document.createElement).toHaveBeenCalledExactlyOnceWith('canvas');
    expect(canvas).toMatchObject({ id: 'lightmap', width: 700, height: 300 });
  });

  it('projects shadows away from the closest unobstructed active fixture, growing with distance', () => {
    const { draw, layer } = lightmapFixture();
    const { lights } = createLighting([bulb(0, 0), bulb(76, 0), bulb(72, 0, { isOn: false }), bulb(70, 100)]);
    draw(lights, [divider]);
    const ctx = renderContext();
    const actor = { x: 70, y: 0 };
    drawEntityShadow(ctx, actor, lights, [divider], 16);
    expect(ctx.rotate).toHaveBeenLastCalledWith(Math.PI);
    expect(ctx.clip).toHaveBeenLastCalledWith(layer.fill.mock.calls[1][0]);
    const short = ctx.createLinearGradient.mock.lastCall[2];
    drawEntityShadow(ctx, { x: 60, y: 0 }, lights, [divider], 16);
    expect(ctx.createLinearGradient.mock.lastCall[2]).toBeGreaterThan(short);
    const calls = ctx.fill.mock.calls.length;
    drawEntityShadow(ctx, { x: 200, y: 200 }, lights, [divider], 16);
    drawEntityShadow(ctx, { x: 40, y: 0 }, [lights[1]], [divider], 16);
    expect(ctx.fill).toHaveBeenCalledTimes(calls);
  });

  it('uses 360px lit and 160px hidden, and applies 0.55x suspicion at the same angle and distance', () => {
    function sample(x, isOn) {
      const guard = makeGuard();
      const world = makeWorld({
        player: makePlayer({ x }),
        guards: [guard],
        ...createLighting([bulb(x, 0, { isOn })]),
      });
      updateGuards(world, STEP);
      return guard;
    }
    expect(sample(360, true).seesPlayer).toBe(true);
    expect(sample(361, true).seesPlayer).toBe(false);
    expect(sample(160, false).seesPlayer).toBe(true);
    expect(sample(161, false).seesPlayer).toBe(false);
    expect(sample(105, false).suspicion).toBeCloseTo(sample(105, true).suspicion * 0.55);
  });

  it('does not instantly alert a suspicious guard using close-range instinct in a shadow', () => {
    const guard = makeGuard({ state: 'SUSPICIOUS', suspicion: 0.5, target: { x: 0, y: 0, kind: 'body' } });
    const world = makeWorld({ player: makePlayer({ x: -50 }), guards: [guard], ...createLighting([]) });
    updateGuards(world, STEP);
    expect(guard).toMatchObject({ state: 'SUSPICIOUS', seesPlayer: true });
    expect(guard.suspicion).toBeCloseTo(0.5 + STEP * 0.55 / GUARD.closeDetectionTime);
  });

  it.each([
    [240, true, true, true], [241, true, true, false],
    [75, false, true, true], [76, false, true, false], [75, true, false, false],
  ])('at body distance %s, lit=%s, door open=%s: finds the body only if visible', (x, isOn, isOpen, seen) => {
    const guard = makeGuard();
    const body = { x, y: 0 };
    const world = makeWorld({
      player: makePlayer({ x: -900 }), guards: [guard], bodies: [body], doors: createDoors([{ ...divider, isOpen }]),
      ...createLighting([bulb(x, 0, { isOn })]),
    });
    updateGuards(world, STEP);
    expect(!!guard.seenBodies?.has(body)).toBe(seen);
  });
});

describe('light switches and bulbs', () => {
  const control = { id: 'sw_1', x: 0, y: 44, targetLightIds: ['bulb'] };

  it('silently blackens linked pools, then has the affected patrol walk over and relight them', () => {
    const patrol = makeGuard({ x: 148, y: 44, angle: Math.PI / 2 });
    const otherRoom = makeGuard({ x: 145, y: -44 });
    const wall = { x: -100, y: -32, w: 400, h: 12 };
    const world = makeWorld({
      guards: [patrol, otherRoom], walls: [wall],
      ...createLighting([bulb(100, 44), bulb(150, 45, { id: 'secondary', switchId: 'sw_1', shootable: false })], [control]),
    });
    expect(lightSwitchCandidate(world)?.id).toBe('sw_1');
    world.player.y = -0.01;
    expect(lightSwitchCandidate(world)).toBeNull();
    world.player.y = 0;
    expect(flipLightSwitch(world)).toBe(true);
    expect(world.lights.every(light => !light.isOn)).toBe(true);
    expect(world.ripples).toEqual([]);
    expect(patrol).toMatchObject({ state: 'SUSPICIOUS', suspicion: 0.55, target: { kind: 'lightSwitch', switchId: 'sw_1' } });
    expect(otherRoom.state).toBe('PATROL');
    world.player.x = -1000;
    updateGuards(world, STEP);
    expect(patrol.x).toBeLessThan(148);
    expect(world.lights.every(light => !light.isOn)).toBe(true);
    for (let i = 0; i < 700 && !world.lights[0].isOn; i++) updateGuards(world, STEP);
    expect(patrol.x).toBeLessThanOrEqual(44);
    expect(world.lights.every(light => light.isOn)).toBe(true);
    expect(patrol.state).toBe('PATROL');
    expect(world.ripples).toEqual([]);
  });

  it('ignores a switch across a closed door', () => {
    const world = makeWorld({
      doors: createDoors([{ x: -50, y: 15, w: 100, h: 12 }]),
      ...createLighting([bulb(0, 100)], [control]),
    });
    expect(flipLightSwitch(world)).toBe(false);
    world.doors[0].isOpen = true;
    expect(flipLightSwitch(world)).toBe(true);
  });

  it('shatters on a swept 16px graze and redirects hearing to the bulb, even after the suppressed shot', () => {
    // Keep the hearer off the shot line while still within suppressor range.
    const nearby = makeGuard({ x: 22, y: 45 });
    const edge = makeGuard({ x: 112, y: 166 });
    const beyond = makeGuard({ x: 112, y: 167 });
    const world = makeWorld({
      guards: [nearby, edge, beyond],
      ...createLighting([bulb(112, 16), bulb(400, 44, { id: 'spare', switchId: 'sw_1' })], [control]),
    });
    fireShot(world, 0, () => 0.5);
    expect(nearby.target.kind).toBe('suppressed');
    updateBullets(world, 0.25);
    expect(world.bullets).toHaveLength(0);
    expect(world.lights[0]).toMatchObject({ isOn: false, shootable: false, broken: true, sparks: LIGHTING.sparkDuration });
    expect(world.ripples.map(wave => wave.maxRadius)).toEqual([95, 150]);
    for (const guard of [nearby, edge]) {
      expect(guard).toMatchObject({ state: 'SUSPICIOUS', target: { x: 112, y: 16, kind: 'glass' } });
    }
    expect(beyond.state).toBe('PATROL');
    flipLightSwitch(world);
    expect(world.lights.every(light => !light.isOn)).toBe(true);
    flipLightSwitch(world);
    expect(world.lights.map(light => light.isOn)).toEqual([false, true]);
    updateLightSparks(world, LIGHTING.sparkDuration);
    expect(world.lights[0].sparks).toBe(0);
  });

  it('does not let a bulb hitbox protrude through a closed door or shatter an unpowered bulb', () => {
    const world = makeWorld({
      doors: createDoors([divider]),
      ...createLighting([bulb(60, 0), bulb(105, 0, { id: 'off', isOn: false })]),
    });
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.25);
    expect(world.lights[0]).toMatchObject({ isOn: true, shootable: true, broken: false });
    world.doors[0].isOpen = true;
    world.player.fireCooldown = 0;
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.25);
    expect(world.lights[0].broken).toBe(true);
    world.player.fireCooldown = 0;
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.25);
    expect(world.bullets).toHaveLength(1);
    expect(world.lights[1]).toMatchObject({ isOn: false, shootable: true, broken: false });
  });
});
