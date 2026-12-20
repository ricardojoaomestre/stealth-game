import { GUARD, LIGHTING, VISIBILITY } from '../config.js';
import { hasLineOfSight } from '../core/math.js';
import { emitSound } from './acoustics.js';
import { solidObstacles } from './doorSystem.js';
import { addSuspicion, isGuardActive, setGuardTarget } from './guardAwareness.js';
import { radialVisibility, visibilityPath } from './visibilitySystem.js';

export function createLighting(lights, lightSwitches = []) {
  return {
    lights: lights?.map(light => ({
      isOn: true, shootable: true, switchId: null, ...light, broken: false, sparks: 0,
    })),
    lightSwitches: lightSwitches.map(control => ({ ...control, targetLightIds: [...(control.targetLightIds ?? [])] })),
  };
}

const clear = (a, b, walls) => hasLineOfSight(a.x, a.y, b.x, b.y, walls);
const withinReach = (a, b, walls) => Math.hypot(a.x - b.x, a.y - b.y) <= LIGHTING.switchReach && clear(a, b, walls);
const inPool = (point, light, walls) =>
  (point.x - light.x) ** 2 + (point.y - light.y) ** 2 <= light.radius ** 2 && clear(light, point, walls);

function litBy(point, lights, walls) {
  return lights.some(light => light.isOn && inPool(point, light, walls));
}

export function updateConcealment(world, walls = solidObstacles(world)) {
  // Maps predating environmental lighting retain their original visibility.
  const inShadow = point => world.lights !== undefined && !litBy(point, world.lights, walls);
  world.player.isInShadow = inShadow(world.player);
  for (const body of world.bodies ?? []) body.isInShadow = inShadow(body);
}

export function guardDetectionRange(guard, player) {
  const range = guard.visionRange ?? GUARD.visionRange;
  return player.isInShadow ? range * LIGHTING.shadowRangeScale : range;
}

export function linkedLights(world, control) {
  return (world.lights ?? []).filter(light => !light.broken &&
    (light.switchId === control.id || control.targetLightIds?.includes(light.id)));
}

export function lightSwitchCandidate(world) {
  const { player } = world;
  if (player.lunge || !world.lightSwitches?.length) return null;
  const walls = solidObstacles(world);
  let best = null, nearest = LIGHTING.switchReach;
  for (const control of world.lightSwitches) {
    const distance = Math.hypot(player.x - control.x, player.y - control.y);
    if (distance > nearest || !clear(player, control, walls) || !linkedLights(world, control).length) continue;
    best = control;
    nearest = distance;
  }
  return best;
}

export function flipLightSwitch(world, control = lightSwitchCandidate(world)) {
  if (!control) return false;
  const lights = linkedLights(world, control);
  if (!lights.length) return false;
  const walls = solidObstacles(world);
  const wasOn = lights.some(light => light.isOn);
  const affected = wasOn ? world.guards.filter(guard => guard.state === 'PATROL' &&
    isGuardActive(guard, world.player) && litBy(guard, lights, walls)) : [];
  for (const light of lights) light.isOn = !wasOn;
  for (const guard of affected) {
    if (litBy(guard, world.lights, walls)) continue;
    addSuspicion(world, guard, control, 'lightSwitch', LIGHTING.switchSuspicion);
    // A previous sight sample must not prevent a patroller from responding to the blackout.
    if (guard.state === 'SUSPICIOUS') {
      setGuardTarget(guard, control, 'lightSwitch', true);
      guard.target.switchId = control.id;
    }
  }
  updateConcealment(world, walls);
  return true;
}

export function restoreLightSwitch(world, guard, id) {
  const control = world.lightSwitches?.find(control => control.id === id);
  const walls = solidObstacles(world);
  if (!control || !withinReach(guard, control, walls)) return false;
  for (const light of linkedLights(world, control)) light.isOn = true;
  updateConcealment(world, walls);
  return true;
}

export function shatterLight(world, light) {
  if (!light.isOn || !light.shootable) return;
  light.isOn = light.shootable = false;
  light.broken = true;
  light.sparks = LIGHTING.sparkDuration;
  emitSound(world, light.x, light.y, LIGHTING.shatterRadius, 'glass');
}

export function updateLightSparks(world, dt) {
  for (const light of world.lights ?? []) {
    if (light.sparks > 0) light.sparks = Math.max(0, light.sparks - dt);
  }
}

const poolPaths = new WeakMap();
const overlaps = ({ x, y, radius }, left, top, w, h) =>
  x + radius >= left && x - radius <= left + w && y + radius >= top && y - radius <= top + h;
const touchesPool = (light, wall) => overlaps(light, wall.x, wall.y, wall.w, wall.h);

function sameOccluders(light, walls, nearby) {
  let i = 0;
  for (const wall of walls) {
    if (touchesPool(light, wall) && wall !== nearby[i++]) return false;
  }
  return i === nearby.length;
}

function poolPath(light, walls) {
  const { x, y, radius } = light;
  const cached = poolPaths.get(light);
  // Walls and door slabs are static; opening a door or completing an objective
  // changes which rectangles are in the obstacle list.
  if (cached?.x === x && cached.y === y && cached.radius === radius &&
      sameOccluders(light, walls, cached.nearby)) return cached.path;
  const nearby = walls.filter(wall => touchesPool(light, wall));
  const path = visibilityPath(radialVisibility(light, nearby, radius));
  poolPaths.set(light, { x, y, radius, nearby, path });
  return path;
}

const stops = (rgb, opacity) =>
  [[0, 1], [0.25, 0.94], [0.5, 0.72], [0.75, 0.31], [0.9, 0.07], [1, 0]]
    .map(([stop, strength]) => [stop, `rgba(${rgb}, ${opacity * strength})`]);
const carveStops = stops('0, 0, 0', 0.98);
const warmStops = stops('255, 225, 165', 0.14);
const ambient = 'rgba(6, 8, 14, 0.92)';

function poolGradient(ctx, { x, y, radius }, colorStops) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  for (const [stop, color] of colorStops) gradient.addColorStop(stop, color);
  return gradient;
}

// The detached lightmap uses one pixel per CSS pixel, independent of the scene
// canvas's DPR. Both layers share the same camera transform in CSS space.
export function createLightmap(document) {
  const canvas = document.createElement('canvas');
  canvas.id = 'lightmap';
  const ctx = canvas.getContext('2d');

  function resize(width, height) {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  function draw(scene, lights, walls, { sight, forward, player }, view, { width, height }) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = ambient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const { x, y, zoom } = view;
    const w = width / zoom, h = height / zoom;
    ctx.save();
    ctx.setTransform(zoom, 0, 0, zoom, -x * zoom, -y * zoom);
    ctx.clip(sight);
    ctx.globalCompositeOperation = 'destination-out';
    // Keep unlit walkable floor readable in sight without adding a fake light
    // source. Maps authored without lighting keep a brighter legacy floor.
    ctx.fillStyle = lights === undefined ? 'rgba(0, 0, 0, 0.86)' : 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(x, y, w, h);
    const pools = [];
    for (const light of lights ?? []) {
      if (light.isOn !== true || light.radius <= 0 || !overlaps(light, x, y, w, h)) continue;
      const path = poolPath(light, walls);
      pools.push({ light, path });
      ctx.fillStyle = poolGradient(ctx, light, carveStops);
      ctx.fill(path);
    }
    // Carve all pools before adding warmth, so overlapping lamps never erase
    // one another's tint. The same sight clip applies to both passes.
    ctx.globalCompositeOperation = 'lighter';
    for (const { light, path } of pools) {
      ctx.fillStyle = poolGradient(ctx, light, warmStops);
      ctx.fill(path);
    }

    // Soften the peripheral range limit, not the wall edges. The existing
    // sight clip intersected with (viewport minus forward cone) leaves only
    // peripheral sight. Blend that rim back into the original ambient layer.
    const outsideForward = visibilityPath(forward);
    outsideForward.rect(x, y, w, h);
    ctx.clip(outsideForward, 'evenodd');
    const { peripheralRadius: range } = VISIBILITY;
    const feather = (rgb, opacity) => {
      const gradient = ctx.createRadialGradient(player.x, player.y, 0, player.x, player.y, range);
      gradient.addColorStop(0.7, `rgba(${rgb}, 0)`);
      gradient.addColorStop(0.86, `rgba(${rgb}, ${opacity * 0.46})`);
      gradient.addColorStop(1, `rgba(${rgb}, ${opacity})`);
      ctx.fillStyle = gradient;
      ctx.fillRect(player.x - range - 1, player.y - range - 1, 2 * range + 2, 2 * range + 2);
    };
    ctx.globalCompositeOperation = 'destination-out';
    feather('0, 0, 0', 1);
    ctx.globalCompositeOperation = 'lighter';
    feather('6, 8, 14', 0.92);
    ctx.restore();

    scene.drawImage(canvas, x, y, w, h);
  }

  return { resize, draw };
}

export function drawEntityShadow(ctx, entity, lights, walls, radius) {
  let nearest, distance = Infinity;
  for (const light of lights ?? []) {
    if (light.isOn !== true) continue;
    const d = Math.hypot(entity.x - light.x, entity.y - light.y);
    if (d >= light.radius || d >= distance || !clear(light, entity, walls)) continue;
    nearest = light;
    distance = d;
  }
  if (!nearest || distance < 1e-3) return;

  const fraction = distance / nearest.radius;
  const length = radius * (1.3 + 2.5 * fraction);
  // Fade near the edge of the pool. Clipping also prevents the projected
  // silhouette from crossing walls, even when the actor is beside one.
  const opacity = 0.58 * Math.min(1, distance / radius, 3 * (1 - fraction));
  ctx.save();
  ctx.clip(poolPath(nearest, walls));
  ctx.translate(entity.x, entity.y);
  ctx.rotate(Math.atan2(entity.y - nearest.y, entity.x - nearest.x));
  const shade = ctx.createLinearGradient(0, 0, length, 0);
  shade.addColorStop(0, `rgba(0, 0, 0, ${opacity})`);
  shade.addColorStop(0.45, `rgba(0, 0, 0, ${opacity * 0.75})`);
  shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shade;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.moveTo(-2, -radius * 0.52);
  ctx.quadraticCurveTo(length * 0.55, -radius * 0.82, length, 0);
  ctx.quadraticCurveTo(length * 0.55, radius * 0.82, -2, radius * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawLightFixtures(ctx, world, visible, reducedMotion, { showSwitches = true } = {}) {
  for (const light of world.lights ?? []) {
    if (!visible(light)) continue;
    const { x, y, isOn, broken, sparks } = light;
    if (isOn === true) {
      ctx.save();
      ctx.shadowColor = '#ffe1a5';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(x - 2, y - 2, 4, 4);
      ctx.restore();
    } else {
      ctx.fillStyle = broken ? '#383d49' : '#636979';
      ctx.fillRect(x - 2, y - 1, 4, 2);
    }
    if (sparks > 0) {
      ctx.save();
      const progress = 1 - sparks / LIGHTING.sparkDuration;
      ctx.globalAlpha = 1 - progress;
      ctx.strokeStyle = '#fff2ca';
      ctx.beginPath();
      for (let i = 0; i < 9; i++) {
        const angle = i * 2.4;
        const distance = 6 + (reducedMotion ? 0.3 : progress) * (18 + i * 2);
        const dx = Math.cos(angle), dy = Math.sin(angle);
        ctx.moveTo(x + dx * distance, y + dy * distance);
        ctx.lineTo(x + dx * (distance + 4), y + dy * (distance + 4));
      }
      ctx.stroke();
      ctx.restore();
    }
  }
  if (!showSwitches) return;
  for (const control of (world.lightSwitches ?? []).filter(visible)) {
    const lights = linkedLights(world, control);
    ctx.fillStyle = '#1f2835';
    ctx.fillRect(control.x - 6, control.y - 7, 12, 14);
    ctx.strokeStyle = '#afbacb';
    ctx.lineWidth = 1;
    ctx.strokeRect(control.x - 6, control.y - 7, 12, 14);
    ctx.fillStyle = lights.some(light => light.isOn) ? '#ffe8b0' : lights.length ? '#85a6ca' : '#414956';
    ctx.fillRect(control.x - 2, control.y - 3, 4, 6);
  }
}
