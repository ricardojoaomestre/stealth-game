import { describe, expect, it } from 'vitest';
import { cameraView, createCamera, resizeCamera, screenToWorld, updateCamera, worldToScreen } from './camera.js';
import { cornerPeek, createVisibility } from '../systems/visibilitySystem.js';

const player = { x: 0, y: 0, angle: 0, speed: 0 };
const mobile = { width: 844, height: 390 };
const desktop = { width: 950, height: 600 };

describe('responsive camera', () => {
  it('preserves the world center when resizing and round-trips pointer coordinates even with shake', () => {
    const camera = createCamera(player, desktop);
    expect(camera.zoom).toBe(1);
    const center = screenToWorld({ x: desktop.width / 2, y: desktop.height / 2 }, camera);
    resizeCamera(camera, desktop, mobile);
    expect(camera.zoom).toBe(0.72);
    const after = screenToWorld({ x: mobile.width / 2, y: mobile.height / 2 }, camera);
    expect(after.x).toBeCloseTo(center.x);
    expect(after.y).toBeCloseTo(center.y);

    Object.assign(camera, { time: 0.1, trauma: 1 });
    const view = cameraView(camera, false);
    const target = { x: 197, y: -82 };
    const point = screenToWorld(worldToScreen(target, view), view);
    expect(point.x).toBeCloseTo(target.x);
    expect(point.y).toBeCloseTo(target.y);
  });

  it('eases toward the 125px peek lead and reveals around a corner from a clear 18px offset', () => {
    const walls = [{ x: 16, y: 20, w: 104, h: 20 }];
    const peek = cornerPeek(player, walls);
    expect(peek).toEqual({ x: 18, y: 0 });
    const camera = createCamera(player, mobile);
    updateCamera(camera, player, mobile, true, 0.1, peek, walls);
    expect(camera.peekX).toBeGreaterThan(0);
    expect(camera.peekX).toBeLessThan(18);
    updateCamera(camera, player, mobile, true, 2, peek, walls);
    expect(camera.x + mobile.width / (2 * camera.zoom)).toBeCloseTo(125);
    expect(camera.peekX).toBeCloseTo(18);
    const cornerTarget = { x: 142, y: 24 };
    const shifted = createVisibility({ x: camera.peekX, y: camera.peekY }, walls);
    expect(createVisibility(player, walls).contains(cornerTarget)).toBe(false);
    expect(shifted.contains(cornerTarget)).toBe(true);
    expect(shifted.contains({ x: 90, y: 30 })).toBe(false);

    updateCamera(camera, player, mobile, false, 0.1, null, walls);
    expect(camera.peekX).toBeGreaterThan(0);
    expect(camera.peekX).toBeLessThan(18);
    const blocked = [...walls, { x: 5, y: -12, w: 2, h: 24 }];
    updateCamera(camera, player, mobile, true, 0.1, cornerPeek(player, blocked), blocked);
    expect(camera.peekX).toBe(0);
  });

  it('does not peek while moving, aiming away, or next to a straight wall with no nearby corner', () => {
    const walls = [{ x: 16, y: 20, w: 104, h: 20 }];
    expect(cornerPeek({ ...player, speed: 30 }, walls)).toBeNull();
    expect(cornerPeek({ ...player, angle: Math.PI }, walls)).toBeNull();
    expect(cornerPeek(player, [{ x: -100, y: 20, w: 200, h: 20 }])).toBeNull();
  });
});
