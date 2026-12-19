import { describe, expect, it } from 'vitest';
import { VISIBILITY } from '../config.js';
import { TAU } from '../core/math.js';
import { cornerPeek, createVisibility } from './visibilitySystem.js';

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

  it('covers the full near circle and only the forward 135° cone beyond it', () => {
    const { peripheral, forward, contains } = createVisibility(origin, []);
    for (let angle = 0.01; angle < TAU; angle += 0.027) {
      const point = radius => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
      const withinCone = Math.min(angle, TAU - angle) < VISIBILITY.halfArc;
      expect(insidePolygon(point(VISIBILITY.peripheralRadius - 0.01), peripheral)).toBe(true);
      expect(contains(point(VISIBILITY.peripheralRadius - 0.01))).toBe(true);
      expect(contains(point(VISIBILITY.peripheralRadius + 1))).toBe(withinCone);
      expect(insidePolygon(point(VISIBILITY.forwardRange - 0.01), forward)).toBe(withinCone);
      expect(contains(point(VISIBILITY.forwardRange - 0.01))).toBe(withinCone);
      expect(contains(point(VISIBILITY.forwardRange + 1))).toBe(false);
    }
  });

  it('does not reveal a guard through a wall even within the 110px peripheral radius', () => {
    const { peripheral, contains } = createVisibility(origin, [{ x: 18, y: -15, w: 12, h: 30 }]);
    for (const [point, visible] of [
      [{ x: 12, y: 0 }, true],
      [{ x: -40, y: 0 }, true],
      [{ x: 40, y: 0 }, false],
      [{ x: 40, y: 31 }, false],
      [{ x: 40, y: 36 }, true],
    ]) {
      expect(insidePolygon(point, peripheral)).toBe(visible);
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
    expect(insidePolygon(point, open.forward)).toBe(true);
    expect(open.contains(point)).toBe(true);

    const closed = createVisibility(origin, [...walls, { x: 100, y: 1, w: 10, h: 1 }]);
    expect(insidePolygon(point, closed.forward)).toBe(false);
    expect(closed.contains(point)).toBe(false);
  });

  it('lights the full visible corner formed by two intersecting wall edges', () => {
    const walls = [{ x: 100, y: 0, w: 50, h: 170 }, { x: 0, y: 120, w: 170, h: 20 }];
    const { forward } = createVisibility(origin, walls);
    expect(insidePolygon({ x: 99.99, y: 119.99 }, forward)).toBe(true);
    expect(insidePolygon({ x: 100.01, y: 120.01 }, forward)).toBe(false);
  });
});
