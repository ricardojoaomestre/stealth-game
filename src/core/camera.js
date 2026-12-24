import { CAMERA, JUICE, VISIBILITY } from '../config.js';
import { clamp, damp, hasLineOfSight } from './math.js';

const viewportZoom = ({ width }) => width < CAMERA.compactWidth ? CAMERA.compactZoom : 1;
const desktopFraming = { offsetY: 20, offsetZ: 6.5 };
const mobileLandscapeFraming = { offsetY: 14.5, offsetZ: 4.8 };

export function perspectiveFraming({ width, height }, mobile) {
  return mobile && width >= height ? mobileLandscapeFraming : desktopFraming;
}

function destination(player, viewport, zoom, lead) {
  return {
    x: player.x - viewport.width / (2 * zoom) + Math.cos(player.angle) * lead,
    y: player.y - viewport.height / (2 * zoom) + Math.sin(player.angle) * lead,
  };
}

export function createCamera(player, viewport) {
  const zoom = viewportZoom(viewport);
  return { ...destination(player, viewport, zoom, CAMERA.lead), zoom, peekX: 0, peekY: 0, trauma: 0, kickX: 0, kickY: 0, time: 0 };
}

export function resizeCamera(camera, previous, viewport) {
  const zoom = viewportZoom(viewport);
  camera.x += previous.width / (2 * camera.zoom) - viewport.width / (2 * zoom);
  camera.y += previous.height / (2 * camera.zoom) - viewport.height / (2 * zoom);
  camera.zoom = zoom;
}

export function screenToWorld({ x, y }, view) {
  const hit = view.unprojectGround?.(x, y);
  if (hit) return hit;
  const zoom = view.zoom ?? 1;
  return { x: view.x + x / zoom, y: view.y + y / zoom };
}

export function worldToScreen({ x, y }, view) {
  if (view.projectGround) return view.projectGround(x, y);
  const zoom = view.zoom ?? 1;
  return { x: (x - view.x) * zoom, y: (y - view.y) * zoom };
}

// The simulation camera owns lead, peek and shake. The perspective renderer
// follows the same ground target without changing the fixed-step camera state.
export function cameraTarget(view, { width, height }) {
  return {
    x: view.x + width / (2 * view.zoom),
    y: view.y + height / (2 * view.zoom),
  };
}

export function addTrauma(camera, amount) {
  camera.trauma = clamp(camera.trauma + amount, 0, 1);
}

export function addShotKick(camera, angle, distance) {
  camera.kickX = (camera.kickX ?? 0) - Math.cos(angle) * distance;
  camera.kickY = (camera.kickY ?? 0) - Math.sin(angle) * distance;
}

export function updateCameraShake(camera, dt) {
  camera.trauma = Math.max(0, camera.trauma - CAMERA.traumaDecay * dt);
  const recover = Math.exp(-JUICE.shotKickRecovery * dt);
  camera.kickX = (camera.kickX ?? 0) * recover;
  camera.kickY = (camera.kickY ?? 0) * recover;
  camera.time += dt;
}

export function updateCamera(camera, player, viewport, aiming, dt, peek = null, walls = []) {
  const { x, y } = destination(player, viewport, camera.zoom, peek ? 0 : aiming ? CAMERA.aimLead : CAMERA.lead);
  const peekScale = CAMERA.peekLead / VISIBILITY.peekOffset;
  const blend = damp(CAMERA.damping, dt);
  camera.x += (x + (peek?.x ?? 0) * peekScale - camera.x) * blend;
  camera.y += (y + (peek?.y ?? 0) * peekScale - camera.y) * blend;
  const peekX = camera.peekX + ((peek?.x ?? 0) - camera.peekX) * blend;
  const peekY = camera.peekY + ((peek?.y ?? 0) - camera.peekY) * blend;
  // An old offset can become blocked when the player moves to another edge.
  const clear = peekX ** 2 + peekY ** 2 > 1e-8 &&
    hasLineOfSight(player.x, player.y, player.x + peekX, player.y + peekY, walls);
  camera.peekX = clear ? peekX : 0;
  camera.peekY = clear ? peekY : 0;
  updateCameraShake(camera, dt);
}

export function cameraView(camera, reduceMotion) {
  const shake = reduceMotion ? 0 : camera.trauma ** 2 * CAMERA.shakePixels / camera.zoom;
  const kickX = reduceMotion ? 0 : camera.kickX ?? 0;
  const kickY = reduceMotion ? 0 : camera.kickY ?? 0;
  return {
    x: camera.x + Math.sin(camera.time * 83) * shake + kickX,
    y: camera.y + Math.sin(camera.time * 109 + 1.3) * shake + kickY,
    zoom: camera.zoom,
  };
}
