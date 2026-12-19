import { describe, expect, it } from 'vitest';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { resolveAim, updatePlayer } from './playerSystem.js';

const view = { x: 0, y: 0 };
const idle = { x: 0, y: 0, tilt: 0 };
const north = { x: 0, y: -1, tilt: 1 };
const neutral = { kind: 'auto' };
const pointer = { kind: 'pointer', x: 100, y: 12 };

function step(world, aim, movement = idle, aiming = false) {
  updatePlayer(world, { movement, aiming, aim, view }, STEP);
}

describe('manual aim and opt-in auto-lock', () => {
  it('keeps explicit aim and never snaps to a guard by default, even at full focus', () => {
    const world = makeWorld({ player: makePlayer({ focus: 1 }), guards: [makeGuard({ x: 100 })] });
    expect(resolveAim(world, pointer, view, true)).toEqual({ angle: Math.atan2(12, 100), target: null });
    step(world, neutral, idle, true);
    expect(world.player.angle).toBe(0);
    expect(world.aimTarget).toBeNull();
  });

  it('resolves a pointer against the zoomed world transform', () => {
    const world = makeWorld({ player: makePlayer({ x: 100, y: 80 }) });
    const camera = { x: 40, y: 30, zoom: 0.72 };
    const aim = { kind: 'pointer', x: (140 - camera.x) * camera.zoom, y: (120 - camera.y) * camera.zoom };
    expect(resolveAim(world, aim, camera).angle).toBeCloseTo(Math.PI / 4);
  });

  it('turns more gently for a small aim-stick deflection than for a full one', () => {
    const gentle = makeWorld();
    const full = makeWorld();
    const aim = { kind: 'angle', angle: Math.PI / 2 };
    step(gentle, { ...aim, strength: 0.3 }, idle, true);
    step(full, { ...aim, strength: 1 }, idle, true);
    expect(gentle.player.angle).toBeGreaterThan(0);
    expect(gentle.player.angle).toBeLessThan(full.player.angle);
    expect(gentle.player.focus).toBe(full.player.focus);
  });

  it.each([neutral, pointer])('faces movement even with assist enabled when %o is not held', aim => {
    const world = makeWorld({ player: makePlayer({ autoLockEnabled: true }), guards: [makeGuard({ x: 100 })] });
    for (let i = 0; i < 120; i++) step(world, aim, north);
    expect(world.player.angle).toBeCloseTo(-Math.PI / 2, 2);
    expect(world.aimTarget).toBeNull();
  });

  it('does not turn toward a hovering pointer during a very small movement tilt', () => {
    const world = makeWorld({ player: makePlayer({ autoLockEnabled: true }) });
    step(world, pointer, { ...north, tilt: 0.08 });
    expect(world.player.angle).toBe(0);
    expect(world.player.y).toBeLessThan(0);
  });

  it('assists a held aim, then stops tracking immediately when released', () => {
    const guard = makeGuard({ x: 0, y: 100 });
    const world = makeWorld({ player: makePlayer({ autoLockEnabled: true }), guards: [guard] });
    step(world, neutral, idle, true);
    expect(world.player.angle).toBeGreaterThan(0);
    expect(world.aimTarget).toBe(guard);
    const { angle } = world.player;
    step(world, neutral);
    expect(world.player.angle).toBe(angle);
    expect(world.aimTarget).toBeNull();
  });

  it('does not pull toward an occluded guard or a guard outside the explicit aim assist arc', () => {
    const world = makeWorld({
      player: makePlayer({ autoLockEnabled: true }),
      guards: [makeGuard({ x: 100 }), makeGuard({ x: 10, y: -100 })],
      walls: [{ x: 40, y: -20, w: 10, h: 40 }],
    });
    expect(resolveAim(world, pointer, view, true)).toEqual({ angle: Math.atan2(12, 100), target: null });
    world.walls = [];
    expect(resolveAim(world, pointer, view, true).angle).toBeLessThan(Math.atan2(12, 100));
    expect(resolveAim(world, pointer, view, false).angle).toBe(Math.atan2(12, 100));
  });
});
