import { describe, expect, it } from 'vitest';
import { CQC, WEAPON } from '../config.js';
import { hasLineOfSight, isCirclePathClear } from '../core/math.js';
import {
  LEVEL_WALLS, PLAYER_RADIUS, STEP, doorwayCenterX, doorwayWalls, makeGuard, makePlayer, makeWorld,
} from '../test/fixtures.js';
import { tryTakedown, updateBullets, updateCqcCandidate, updateKoStaggers, updatePlayer } from './playerSystem.js';

describe('updatePlayer doorway clearance', () => {
  it.each([-1, 1])('respects a doorway with %i px of clearance', clearance => {
    const gap = 2 * PLAYER_RADIUS + clearance;
    const walls = doorwayWalls(gap);
    const x = doorwayCenterX(gap);
    const world = makeWorld({ walls, player: makePlayer({ x, y: 300 }) });
    const controls = {
      movement: { x: 0, y: -1, tilt: 1, silent: false },
      aiming: false,
      aim: { kind: 'auto' },
    };

    for (let i = 0; i < 180; i++) updatePlayer(world, controls, STEP);

    if (clearance < 0) {
      expect(world.player.y).toBeGreaterThanOrEqual(walls[0].y + walls[0].h);
    } else {
      expect(world.player.y).toBeLessThan(walls[0].y);
    }
  });
});

describe('updateBullets virtual projectiles', () => {
  const wall = { x: 250, y: 150, w: 40, h: 120 };

  function bulletFrom(x, y, targetX) {
    const speed = WEAPON.suppressed.speed;
    const dx = targetX - x;
    const dist = Math.abs(dx);
    return {
      x,
      y,
      vx: (dx / dist) * speed,
      vy: 0,
      lethal: true,
      life: WEAPON.bulletLife,
    };
  }

  it('removes the bullet on a wall impact before a farther guard', () => {
    const guard = makeGuard({ x: 420, y: 200 });
    const world = makeWorld({
      walls: [wall],
      guards: [guard],
      bullets: [bulletFrom(100, 200, 500)],
    });

    updateBullets(world, 0.4);

    expect(world.guards).toHaveLength(1);
    expect(world.bullets).toHaveLength(0);
    expect(world.ripples.some(r => r.color === '#fca5a5')).toBe(true);
  });

  it('eliminates a nearer guard when the ray is unobstructed', () => {
    const near = makeGuard({ x: 220, y: 200 });
    const far = makeGuard({ x: 420, y: 200 });
    const world = makeWorld({
      walls: [{ x: 360, y: 150, w: 40, h: 120 }],
      guards: [near, far],
      bullets: [bulletFrom(100, 200, 500)],
    });

    updateBullets(world, 0.4);
    updateKoStaggers(world, 1);

    expect(world.guards).toHaveLength(1);
    expect(world.guards[0]).toBe(far);
    expect(world.bullets).toHaveLength(0);
  });
});

describe('CQC path and line-of-sight gates', () => {
  function rearApproachPlayer(guard) {
    const dx = -Math.cos(guard.angle);
    const dy = -Math.sin(guard.angle);
    const dist = CQC.reach - 8;
    return makePlayer({
      x: guard.x + dx * dist,
      y: guard.y + dy * dist,
      angle: guard.angle + Math.PI,
    });
  }

  it('offers a takedown when LOS and lunge path are both clear', () => {
    const guard = makeGuard({ x: 650, y: 250, angle: -Math.PI / 2, baseAngle: -Math.PI / 2 });
    const player = rearApproachPlayer(guard);
    const grabX = guard.x - Math.cos(guard.angle) * CQC.grabOffset;
    const grabY = guard.y - Math.sin(guard.angle) * CQC.grabOffset;
    expect(hasLineOfSight(player.x, player.y, guard.x, guard.y, LEVEL_WALLS)).toBe(true);
    expect(isCirclePathClear(player.x, player.y, grabX, grabY, player.radius, LEVEL_WALLS)).toBe(true);

    const world = makeWorld({ player, guards: [guard], walls: LEVEL_WALLS });
    updateCqcCandidate(world);
    expect(world.cqcCandidate).toBe(guard);
    expect(tryTakedown(world)).toBe(true);
    expect(world.player.lunge?.guard).toBe(guard);
  });

  it('rejects a takedown when a divider blocks line of sight', () => {
    const guard = makeGuard({ x: 520, y: 330, angle: 0, baseAngle: 0 });
    const player = rearApproachPlayer(guard);
    expect(hasLineOfSight(player.x, player.y, guard.x, guard.y, LEVEL_WALLS)).toBe(false);

    const world = makeWorld({ player, guards: [guard], walls: LEVEL_WALLS });
    updateCqcCandidate(world);
    expect(world.cqcCandidate).toBeNull();
    expect(tryTakedown(world)).toBe(false);
  });

  it('rejects a takedown when the grab path is blocked even with clear LOS', () => {
    const walls = [{ x: 305, y: 70, w: 10, h: 20 }];
    const guard = makeGuard({ x: 300, y: 40, angle: -Math.PI / 2, baseAngle: -Math.PI / 2 });
    const player = rearApproachPlayer(guard);
    const grabX = guard.x - Math.cos(guard.angle) * CQC.grabOffset;
    const grabY = guard.y - Math.sin(guard.angle) * CQC.grabOffset;
    expect(hasLineOfSight(player.x, player.y, guard.x, guard.y, walls)).toBe(true);
    expect(isCirclePathClear(player.x, player.y, grabX, grabY, player.radius, walls)).toBe(false);

    const world = makeWorld({ player, guards: [guard], walls });
    updateCqcCandidate(world);
    expect(world.cqcCandidate).toBeNull();
    expect(tryTakedown(world)).toBe(false);
  });
});