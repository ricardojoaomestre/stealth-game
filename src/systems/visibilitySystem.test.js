import { describe, expect, it, vi } from 'vitest';
import { VISIBILITY } from '../config.js';
import { TAU } from '../core/math.js';
import { cornerPeek, createVisibility, sightGradient } from './visibilitySystem.js';

const origin = { x: 0, y: 0, angle: 0 };

function insidePolygon({ x, y }, polygon) {
  let inside = false;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

describe('player visibility', () => {
  it('finds the nearest usable lip within 42px independently of facing', () => {
    const walls = [{ x: 0, y: 0, w: 200, h: 30 }];
    const player = { x: 34, y: -Math.sqrt(42 ** 2 - 34 ** 2), angle: 0 };
    expect(cornerPeek(player, walls)).toEqual({ x: -26, y: 0 });
    expect(cornerPeek({ ...player, angle: Math.PI }, walls)).toEqual({ x: -26, y: 0 });
    expect(cornerPeek({ ...player, x: 35 }, walls)).toBeNull();
    expect(cornerPeek({ ...player, x: 176 }, walls)).toEqual({ x: 26, y: 0 });
    const target = { x: -20, y: 50 };
    expect(createVisibility(player, walls).contains(target)).toBe(false);
    expect(createVisibility({ ...player, angle: Math.PI / 2 }, walls,
      { x: player.x - 26, y: player.y }).contains(target)).toBe(true);
  });

  it('keeps leaning outward as the player slides across the lip', () => {
    const walls = [{ x: 0, y: 0, w: 200, h: 30 }];
    for (const x of [0.01, 0, -0.01]) {
      expect(cornerPeek({ x, y: -14 }, walls)).toEqual({ x: -26, y: 0 });
    }
  });

  it('ignores wall joins and unusable lips where another wall blocks the lean', () => {
    const straightWall = [{ x: -100, y: 20, w: 100, h: 20 }, { x: 0, y: 20, w: 100, h: 20 }];
    expect(cornerPeek(origin, straightWall)).toBeNull();
    expect(cornerPeek(origin, [])).toBeNull();
    const walls = [{ x: 16, y: 20, w: 104, h: 20 }, { x: -32, y: -100, w: 9, h: 200 }];
    // The horizontal lean is blocked, but the other corridor is still clear.
    expect(cornerPeek(origin, walls)).toEqual({ x: 0, y: -26 });
    expect(cornerPeek(origin, [...walls, { x: -100, y: -34, w: 200, h: 10 }])).toBeNull();
  });

  it('covers the full 430px circle regardless of facing, including the fog rim', () => {
    const { radial, peek, contains } = createVisibility(origin, []);
    expect(peek).toEqual([]);
    expect(createVisibility({ ...origin, angle: Math.PI }, []).radial).toEqual(radial);
    for (let angle = 0.01; angle < TAU; angle += 0.027) {
      const point = radius => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
      expect(insidePolygon(point(VISIBILITY.fogRadius - 0.01), radial)).toBe(true);
      expect(contains(point(VISIBILITY.fogRadius - 0.01))).toBe(true);
      expect(contains(point(VISIBILITY.fogRadius + 1))).toBe(false);
    }
  });

  it('shares a smooth 290px-to-430px gradient between renderers', () => {
    const gradient = { addColorStop: vi.fn() };
    const ctx = { createRadialGradient: vi.fn(() => gradient) };
    expect(sightGradient(ctx, origin, String)).toBe(gradient);
    expect(ctx.createRadialGradient).toHaveBeenCalledWith(0, 0, 290, 0, 0, 430);
    expect(gradient.addColorStop.mock.calls.map(([, fade]) => Number(fade))).toEqual([
      0, 0.04296875, 0.15625, 0.31640625, 0.5, 0.68359375, 0.84375, 0.95703125, 1,
    ]);
  });

  it('does not reveal a nearby guard through a wall, even behind the player', () => {
    const { radial, contains } = createVisibility(origin, [{ x: -30, y: -15, w: 12, h: 30 }]);
    for (const [point, visible] of [
      [{ x: -12, y: 0 }, true],
      [{ x: 40, y: 0 }, true],
      [{ x: -40, y: 0 }, false],
      [{ x: -40, y: 31 }, false],
      [{ x: -40, y: 36 }, true],
    ]) {
      expect(insidePolygon(point, radial)).toBe(visible);
      expect(contains(point)).toBe(visible);
    }
  });

  it('resolves a narrow opening between perimeter rays and updates when a door is removed', () => {
    const walls = [
      { x: 100, y: -100, w: 10, h: 101 },
      { x: 100, y: 2, w: 10, h: 100 },
    ];
    const point = { x: 180, y: 2.5 };
    const open = createVisibility(origin, walls);
    expect(insidePolygon(point, open.radial)).toBe(true);
    expect(open.contains(point)).toBe(true);

    const closed = createVisibility(origin, [...walls, { x: 100, y: 1, w: 10, h: 1 }]);
    expect(insidePolygon(point, closed.radial)).toBe(false);
    expect(closed.contains(point)).toBe(false);
  });

  it('lights the full visible corner formed by two intersecting wall edges', () => {
    const walls = [{ x: 100, y: 0, w: 50, h: 170 }, { x: 0, y: 120, w: 170, h: 20 }];
    const { radial } = createVisibility(origin, walls);
    expect(insidePolygon({ x: 99.99, y: 119.99 }, radial)).toBe(true);
    expect(insidePolygon({ x: 100.01, y: 120.01 }, radial)).toBe(false);
  });

  it('adds corner sight without moving the base radius or leaning through cover', () => {
    const walls = [{ x: 0, y: 0, w: 200, h: 30 }];
    const player = { x: 20, y: -18 };
    const lean = { x: -6, y: -18 };
    const aroundCorner = { x: -25, y: 65 };
    const behindCover = { x: 60, y: 150 };
    const beyondRange = { x: -411, y: -18 };
    const sight = createVisibility(player, walls, lean);
    expect(insidePolygon(aroundCorner, sight.radial)).toBe(false);
    expect(insidePolygon(aroundCorner, sight.peek)).toBe(true);
    expect(sight.contains(aroundCorner)).toBe(true);
    expect(sight.contains(behindCover)).toBe(false);
    expect(insidePolygon(beyondRange, sight.peek)).toBe(false);
    expect(sight.contains(beyondRange)).toBe(false);
    expect(createVisibility(player, [...walls, { x: 2, y: -25, w: 5, h: 9 }], lean).peek).toEqual([]);
  });
});
