import { CAMERA } from '../config.js';
import { clamp, damp } from './math.js';

function destination(player, viewport, aiming) {
  const lead = aiming ? CAMERA.aimLead : CAMERA.lead;
  return {
    x: player.x - viewport.width / 2 + Math.cos(player.angle) * lead,
    y: player.y - viewport.height / 2 + Math.sin(player.angle) * lead,
  };
}

export function createCamera(player, viewport) {
  return { ...destination(player, viewport, false), trauma: 0, time: 0 };
}

export function addTrauma(camera, amount) {
  camera.trauma = clamp(camera.trauma + amount, 0, 1);
}

export function updateCamera(camera, player, viewport, aiming, dt) {
  const { x, y } = destination(player, viewport, aiming);
  const blend = damp(CAMERA.damping, dt);
  camera.x += (x - camera.x) * blend;
  camera.y += (y - camera.y) * blend;
  camera.trauma = Math.max(0, camera.trauma - CAMERA.traumaDecay * dt);
  camera.time += dt;
}

export function cameraView(camera, reduceMotion) {
  const shake = reduceMotion ? 0 : camera.trauma ** 2 * CAMERA.shakePixels;
  return {
    x: camera.x + Math.sin(camera.time * 83) * shake,
    y: camera.y + Math.sin(camera.time * 109 + 1.3) * shake,
  };
}
