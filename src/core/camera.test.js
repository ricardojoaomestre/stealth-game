import { describe, expect, it } from 'vitest';
import {
  cameraTarget, cameraView, createCamera, perspectiveFraming, resizeCamera, screenToWorld, updateCamera, worldToScreen,
} from './camera.js';
import { cornerPeek, createVisibility } from '../systems/visibilitySystem.js';

const player = { x: 0, y: 0, angle: 0, speed: 0 };
const mobile = { width: 844, height: 390 };
const desktop = { width: 950, height: 600 };

describe('responsive camera', () => {
  it('uses the closer 3D framing only in touch landscape', () => {
    expect(perspectiveFraming(mobile, true)).toEqual({ offsetY: 14.5, offsetZ: 4.8 });
    const unchanged = { offsetY: 20, offsetZ: 6.5 };
    expect(perspectiveFraming(desktop, false)).toEqual(unchanged);
    expect(perspectiveFraming(mobile, false)).toEqual(unchanged);
    expect(perspectiveFraming({ width: mobile.height, height: mobile.width }, true)).toEqual(unchanged);
  });

  it('lets a rendered perspective view provide ground projection without changing the simulation camera', () => {
    const camera = createCamera(player, mobile);
    const view = cameraView(camera, true);
    const projected = {
      ...view,
      projectGround: (x, y) => ({ x: 2 * x + 20, y: y / 2 + 40 }),
      unprojectGround: (x, y) => y < 0 ? null : ({ x: (x - 20) / 2, y: (y - 40) * 2 }),
    };
    expect(cameraTarget(projected, mobile)).toEqual({ x: 30, y: 0 });
    expect(worldToScreen({ x: 80, y: 20 }, projected)).toEqual({ x: 180, y: 50 });
    expect(screenToWorld({ x: 180, y: 50 }, projected)).toEqual({ x: 80, y: 20 });
    expect(screenToWorld({ x: 180, y: -1 }, projected)).toEqual(screenToWorld({ x: 180, y: -1 }, view));
    expect(camera).not.toHaveProperty('unprojectGround');
  });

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

  it('keeps the player framed relative to the live viewport center after rotation', () => {
    const portrait = { width: mobile.height, height: mobile.width };
    const camera = createCamera(player, portrait);
    const before = worldToScreen(player, camera);

    resizeCamera(camera, portrait, mobile);
    updateCamera(camera, player, mobile, false, 1);

    const after = worldToScreen(player, camera);
    expect(after.x - mobile.width / 2).toBeCloseTo(before.x - portrait.width / 2);
    expect(after.y - mobile.height / 2).toBeCloseTo(before.y - portrait.height / 2);
  });

  it('eases toward the 135px corner lead and reveals around the corner from a 26px origin', () => {
    const walls = [{ x: -16, y: 20, w: 104, h: 20 }];
    const peek = cornerPeek(player, walls);
    expect(peek).toEqual({ x: -26, y: 0 });
    const facingAway = { ...player, angle: Math.PI / 2 };
    const camera = createCamera(facingAway, mobile);
    updateCamera(camera, facingAway, mobile, true, 0.1, peek, walls);
    expect(camera.peekX).toBeLessThan(0);
    expect(camera.peekX).toBeGreaterThan(-26);
    updateCamera(camera, facingAway, mobile, true, 3, peek, walls);
    expect(camera.x + mobile.width / (2 * camera.zoom)).toBeCloseTo(-135);
    expect(camera.y + mobile.height / (2 * camera.zoom)).toBeCloseTo(0);
    expect(camera.peekX).toBeCloseTo(-26);
    const cornerTarget = { x: -27, y: 100 };
    const shifted = createVisibility({ x: camera.peekX, y: camera.peekY }, walls);
    expect(createVisibility(player, walls).contains(cornerTarget)).toBe(false);
    expect(shifted.contains(cornerTarget)).toBe(true);
    expect(shifted.contains({ x: 60, y: 50 })).toBe(false);

    updateCamera(camera, facingAway, mobile, false, 0.1, null, walls);
    expect(camera.peekX).toBeLessThan(0);
    expect(camera.peekX).toBeGreaterThan(-26);
    expect(camera.x + mobile.width / (2 * camera.zoom)).toBeGreaterThan(-135);
    const blocked = [...walls, { x: -7, y: -12, w: 2, h: 24 }];
    updateCamera(camera, player, mobile, true, 0.1, cornerPeek(player, blocked), blocked);
    expect(camera.peekX).toBe(0);
  });

  it('does not lean the fog origin while only aiming', () => {
    const camera = createCamera(player, desktop);
    updateCamera(camera, player, desktop, true, 3);
    expect(camera.x + desktop.width / 2).toBeCloseTo(55);
    expect(camera.peekX).toBe(0);
    expect(camera.peekY).toBe(0);
  });
});
