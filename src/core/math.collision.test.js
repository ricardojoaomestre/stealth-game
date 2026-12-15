import { describe, expect, it } from 'vitest';
import {
  PLAYER_RADIUS,
  DIAGONAL_SLIDE_WALLS,
  INSIDE_CORNER_WALLS,
  LEVEL_WALLS,
  STEP,
  doorwayCenterX,
  doorwayWalls,
} from '../test/fixtures.js';
import {
  circleAabb,
  hasLineOfSight,
  isCirclePathClear,
  moveCircle,
  segmentAabbTime,
} from './math.js';

const PIXEL = 0.5;

function expectClearOfWalls(body, walls) {
  for (const wall of walls) {
    expect(circleAabb(body.x, body.y, body.radius, wall)).toBeNull();
  }
}

describe('moveCircle diagonal wall slide', () => {
  it('zeros inward normal velocity but keeps tangential speed along the wall', () => {
    const body = {
      x: 120,
      y: 150,
      radius: PLAYER_RADIUS,
      vx: 210,
      vy: 210,
    };
    const walls = DIAGONAL_SLIDE_WALLS;
    for (let i = 0; i < 180; i++) moveCircle(body, walls, STEP);

    expect(body.y + body.radius).toBeLessThanOrEqual(200 + PIXEL);
    expect(body.vy).toBeCloseTo(0, 0);
    expect(body.vx).toBeCloseTo(210, 0);
  });
});

describe('moveCircle inside corner', () => {
  it('settles in a concave corner without penetrating either wall', () => {
    const walls = INSIDE_CORNER_WALLS;
    const body = {
      x: 120,
      y: 120,
      radius: PLAYER_RADIUS,
      vx: -260,
      vy: 260,
    };
    for (let i = 0; i < 240; i++) moveCircle(body, walls, STEP);

    expect(body.x - body.radius).toBeGreaterThanOrEqual(40 - PIXEL);
    expect(body.y + body.radius).toBeLessThanOrEqual(280 + PIXEL);
    expectClearOfWalls(body, walls);
    expect(Math.hypot(body.vx, body.vy)).toBeLessThan(260);
  });
});

describe('isCirclePathClear narrow doorways', () => {
  const gapOpts = { y: 200, h: 40 };
  const below = 120;
  const above = 360;

  it('allows transit when the doorway is wider than the player diameter', () => {
    const gap = 40;
    const walls = doorwayWalls(gap, gapOpts);
    const x = doorwayCenterX(gap, { leftSpan: 100 });
    expect(isCirclePathClear(x, below, x, above, PLAYER_RADIUS, walls)).toBe(true);
  });

  it('blocks transit when the doorway is narrower than the player diameter', () => {
    const gap = 28;
    const walls = doorwayWalls(gap, gapOpts);
    const x = doorwayCenterX(gap, { leftSpan: 100 });
    expect(isCirclePathClear(x, below, x, above, PLAYER_RADIUS, walls)).toBe(false);
  });

  it('moveCircle rises through a wide doorway but stays south of a too-tight one', () => {
    const wideGap = 40;
    const narrowGap = 20;
    const wideWalls = doorwayWalls(wideGap, gapOpts);
    const narrowWalls = doorwayWalls(narrowGap, gapOpts);
    const wide = {
      x: doorwayCenterX(wideGap),
      y: 300,
      radius: PLAYER_RADIUS,
      vx: 0,
      vy: -280,
    };
    const narrow = { ...wide, x: doorwayCenterX(narrowGap) };
    const wallSouthFace = gapOpts.y + gapOpts.h;

    for (let i = 0; i < 150; i++) moveCircle(wide, wideWalls, STEP);
    for (let i = 0; i < 150; i++) moveCircle(narrow, narrowWalls, STEP);

    expect(wide.y).toBeLessThan(gapOpts.y);
    expect(narrow.y - PLAYER_RADIUS).toBeGreaterThan(wallSouthFace - PIXEL);
    expectClearOfWalls(wide, wideWalls);
    expectClearOfWalls(narrow, narrowWalls);
  });
});

describe('hasLineOfSight with level geometry', () => {
  it('reports blocked sight lines through the vertical divider', () => {
    const spawn = { x: 300, y: 350 };
    const patrol = { x: 640, y: 310 };
    expect(hasLineOfSight(spawn.x, spawn.y, patrol.x, patrol.y, LEVEL_WALLS)).toBe(false);
  });

  it('reports clear sight in open space beside the divider', () => {
    expect(hasLineOfSight(300, 350, 380, 350, LEVEL_WALLS)).toBe(true);
  });
});

describe('segmentAabbTime (bullet vs wall ordering)', () => {
  it('returns earlier impact time for the nearer wall along the ray', () => {
    const near = { x: 200, y: 160, w: 30, h: 120 };
    const far = { x: 360, y: 160, w: 30, h: 120 };
    const tNear = segmentAabbTime(80, 200, 500, 200, near);
    const tFar = segmentAabbTime(80, 200, 500, 200, far);
    expect(tNear).toBeLessThan(tFar);
    expect(tNear).toBeGreaterThan(0);
    expect(tNear).toBeLessThan(1);
  });
});