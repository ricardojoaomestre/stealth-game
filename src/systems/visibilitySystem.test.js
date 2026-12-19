import { describe, expect, it } from 'vitest';
import { VISIBILITY } from '../config.js';
import { TAU } from '../core/math.js';
import { createVisibility } from './visibilitySystem.js';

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
  it('covers the radial lighting cutoff in all directions, including between perimeter rays', () => {
    const { polygon, contains } = createVisibility(origin, []);
    for (let angle = 0.01; angle < TAU; angle += 0.027) {
      const point = radius => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
      expect(insidePolygon(point(VISIBILITY.shadowRadius - 0.01), polygon)).toBe(true);
      expect(contains(point(VISIBILITY.shadowRadius - 0.01))).toBe(true);
      expect(contains(point(VISIBILITY.shadowRadius + 1))).toBe(false);
    }
  });

  it('does not reveal a guard through a wall even within the 55px peripheral radius', () => {
    const { polygon, contains } = createVisibility(origin, [{ x: 18, y: -15, w: 12, h: 30 }]);
    for (const [point, visible] of [
      [{ x: 12, y: 0 }, true],
      [{ x: -40, y: 0 }, true],
      [{ x: 40, y: 0 }, false],
      [{ x: 40, y: 31 }, false],
      [{ x: 40, y: 36 }, true],
    ]) {
      expect(insidePolygon(point, polygon)).toBe(visible);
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
    expect(insidePolygon(point, open.polygon)).toBe(true);
    expect(open.contains(point)).toBe(true);

    const closed = createVisibility(origin, [...walls, { x: 100, y: 1, w: 10, h: 1 }]);
    expect(insidePolygon(point, closed.polygon)).toBe(false);
    expect(closed.contains(point)).toBe(false);
  });

  it('lights the full visible corner formed by two intersecting wall edges', () => {
    const walls = [{ x: 100, y: 0, w: 50, h: 170 }, { x: 0, y: 120, w: 170, h: 20 }];
    const { polygon } = createVisibility(origin, walls);
    expect(insidePolygon({ x: 99.99, y: 119.99 }, polygon)).toBe(true);
    expect(insidePolygon({ x: 100.01, y: 120.01 }, polygon)).toBe(false);
  });
});
