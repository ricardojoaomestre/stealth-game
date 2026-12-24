import { BODY_DRAG, GUARD, JUICE, MOVEMENT } from '../config.js';
import { addTrauma } from '../core/camera.js';
import { clamp, moveCircle, TAU } from '../core/math.js';
import { movementObstacles } from './doorSystem.js';

export function createJuice() {
  return {
    hitstopTimer: 0, recoilTimer: 0, muzzle: null, sparks: [], casings: [], dust: [],
    dustDistance: 0, heel: 1, lkpGhost: null,
  };
}

const effects = world => world.juice ??= createJuice();
const age = (time, dt) => Math.max(0, time - dt);

export function consumeHitstop(world, dt) {
  const juice = world.juice;
  if (!juice?.hitstopTimer) return false;
  juice.hitstopTimer = juice.hitstopTimer <= dt + 1e-9 ? 0 : juice.hitstopTimer - dt;
  return true;
}

export function hitstop(world, trauma = JUICE.impactTrauma) {
  effects(world).hitstopTimer = JUICE.hitstopDuration;
  addTrauma(world.camera, trauma);
}

export function flashHit(entity) {
  entity.hitFlashTimer = JUICE.hitFlashDuration;
}

export function knockBack(entity, angle, speed = JUICE.knockbackSpeed) {
  entity.knockback = { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
}

export function updateKnockbacks(world, dt) {
  let walls;
  function slide(entity, radius) {
    if (!entity.knockback) return;
    const body = { x: entity.x, y: entity.y, radius, ...entity.knockback };
    moveCircle(body, walls ??= movementObstacles(world), dt);
    entity.x = body.x;
    entity.y = body.y;
    const friction = Math.exp(-JUICE.floorFriction * dt);
    const vx = body.vx * friction, vy = body.vy * friction;
    entity.knockback = Math.hypot(vx, vy) > JUICE.slideStopSpeed ? { vx, vy } : null;
  }
  for (const guard of world.guards) slide(guard, GUARD.radius);
  if (world.vip && world.vip.state !== 'dead') slide(world.vip, world.vip.radius ?? GUARD.radius);
  for (const body of world.bodies ?? []) {
    if (body !== world.player.draggedBody) slide(body, BODY_DRAG.radius);
  }
}

const muzzleProfile = player => JUICE.muzzle[player.suppressed ? 'suppressed' : 'loud'];
export const muzzleDistance = player => player.radius + muzzleProfile(player).extension;
export const barrelRecoil = juice => JUICE.recoilDistance * ((juice?.recoilTimer ?? 0) / JUICE.recoilRecovery) ** 2;

export function shotJuice(world, angle, shotAngle) {
  const juice = effects(world);
  const { player } = world;
  const fx = Math.cos(angle), fy = Math.sin(angle);
  const reach = muzzleDistance(player);
  const profile = muzzleProfile(player);
  juice.recoilTimer = JUICE.recoilRecovery;
  juice.muzzle = {
    x: player.x + fx * reach, y: player.y + fy * reach, angle: shotAngle, life: profile.duration, ...profile,
  };

  const { casing } = JUICE;
  if (juice.casings.length >= casing.limit) juice.casings.shift();
  juice.casings.push({
    x: player.x - fy * player.radius * 0.6,
    y: player.y + fx * player.radius * 0.6,
    radius: 2,
    vx: (-fy + fx * 0.25) * casing.speed,
    vy: (fx + fy * 0.25) * casing.speed,
    angle, spin: juice.casings.length % 2 ? -17 : 19,
    flight: casing.flightTime, bounces: 1, height: 0,
  });
}

export function sparkImpact(world, x, y, angle, surface = false) {
  const { sparks } = effects(world);
  const config = JUICE.sparks;
  x += Math.cos(angle) * 0.75;
  y += Math.sin(angle) * 0.75;
  for (let i = 0; i < config.count; i++) {
    const offset = (2 * i / (config.count - 1) - 1) * config.spread;
    const direction = angle + offset;
    const speed = config.minSpeed + (config.maxSpeed - config.minSpeed) * ((i * 3) % 7) / 6;
    sparks.push({
      x, y, vx: Math.cos(direction) * speed, vy: Math.sin(direction) * speed,
      color: surface ? '#fcd78e' : '#bae6fd',
      life: config.duration * (0.7 + 0.3 * (i % 3) / 2),
    });
  }
}

export function updateRunDust(world, dx, dy) {
  const { player } = world;
  if (player.speed <= MOVEMENT.silentWalkCap) {
    if (world.juice) world.juice.dustDistance = 0;
    return;
  }
  const distance = Math.hypot(dx, dy);
  if (!distance) return;
  const juice = effects(world);
  if ((juice.dustDistance += distance) < JUICE.dust.spacing) return;
  juice.dustDistance %= JUICE.dust.spacing;
  const fx = dx / distance, fy = dy / distance;
  const heel = (juice.heel *= -1) * player.radius * 0.32;
  juice.dust.push({
    x: player.x - fx * player.radius * 0.72 - fy * heel,
    y: player.y - fy * player.radius * 0.72 + fx * heel,
    vx: -fx * JUICE.dust.drift, vy: -fy * JUICE.dust.drift, life: JUICE.dust.duration,
  });
}

const samePosition = (a, b) => a && a.x === b.x && a.y === b.y;

export function trackPlayerSight(world, observer, visible, alert) {
  const previous = observer.lastPlayerSight;
  if (visible && alert != null) {
    const { x, y, angle } = world.player;
    const sight = observer.lastPlayerSight ??= {};
    Object.assign(sight, { x, y, angle });
    const ghost = world.juice?.lkpGhost;
    if (ghost?.observer === observer) ghost.fading = true;
  } else {
    observer.lastPlayerSight = null;
    if (!visible && previous && alert != null) {
      effects(world).lkpGhost = { ...previous, alert, observer, time: 0, life: JUICE.ghost.fadeDuration, fading: false };
      return previous;
    }
  }
  return null;
}

export function startLkpSearch(world, guard) {
  const ghost = world.juice?.lkpGhost;
  // Navigation may nudge a wall-adjacent sighting to the nearest standable point.
  if (ghost && samePosition(guard.target, ghost) &&
      Math.hypot(guard.x - ghost.x, guard.y - ghost.y) <= GUARD.radius) ghost.fading = true;
}

function updateLkpGhost(world, dt) {
  const ghost = world.juice.lkpGhost;
  if (!ghost) return;
  ghost.time += dt;
  const cameraTracking = world.security?.cameras?.includes(ghost.observer) &&
    !ghost.observer.disabled && ghost.observer.suspicion > 0;
  const guardsTracking = world.guards.some(guard => guard.state !== 'PATROL' && samePosition(guard.target, ghost));
  if (!cameraTracking && !guardsTracking) ghost.fading = true;
  if (ghost.fading && (ghost.life = age(ghost.life, dt)) === 0) world.juice.lkpGhost = null;
}

export function updateJuice(world, dt) {
  const juice = world.juice;
  if (!juice) return;
  juice.recoilTimer = age(juice.recoilTimer, dt);
  if (juice.muzzle && (juice.muzzle.life = age(juice.muzzle.life, dt)) === 0) juice.muzzle = null;
  for (const group of [world.guards, world.bodies, world.security?.cameras, world.targets]) {
    for (const entity of group ?? []) {
      if (entity.hitFlashTimer > 0) entity.hitFlashTimer = age(entity.hitFlashTimer, dt);
    }
  }
  for (const particles of [juice.sparks, juice.dust]) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      if ((particle.life = age(particle.life, dt)) === 0) particles.splice(i, 1);
      else {
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
      }
    }
  }
  let walls;
  const config = JUICE.casing;
  for (const casing of juice.casings) {
    if (casing.flight <= 0) continue;
    moveCircle(casing, walls ??= movementObstacles(world), dt);
    const friction = Math.exp(-config.friction * dt);
    casing.vx *= friction;
    casing.vy *= friction;
    casing.angle += casing.spin * dt;
    const duration = casing.bounces ? config.flightTime : config.bounceTime;
    casing.flight = age(casing.flight, dt);
    casing.height = Math.sin(Math.PI * casing.flight / duration) * (casing.bounces ? 5 : 2);
    if (!casing.flight && casing.bounces) {
      casing.bounces--;
      casing.flight = config.bounceTime;
      casing.vx *= config.bounce;
      casing.vy *= config.bounce;
      casing.spin *= config.bounce;
    }
  }
  updateLkpGhost(world, dt);
}

export function drawFloorJuice(ctx, juice, reducedMotion, isVisible) {
  if (!juice) return;
  ctx.save();
  for (const casing of juice.casings) {
    if (!isVisible(casing)) continue;
    ctx.save();
    ctx.translate(casing.x, casing.y - (reducedMotion ? 0 : casing.height));
    ctx.rotate(casing.angle);
    ctx.fillStyle = '#181611';
    ctx.fillRect(-3, -1.5, 6, 3);
    ctx.fillStyle = '#b28a49';
    ctx.fillRect(-2, -1, 4, 2);
    ctx.restore();
  }
  if (!reducedMotion) {
    ctx.fillStyle = '#b7c1ce';
    for (const pip of juice.dust) {
      if (!isVisible(pip)) continue;
      ctx.globalAlpha = 0.24 * pip.life / JUICE.dust.duration;
      ctx.fillRect(pip.x - 1, pip.y - 1, 2, 2);
    }
  }
  ctx.restore();
}

export function drawImpactJuice(ctx, juice) {
  if (!juice) return;
  ctx.save();
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  for (const spark of juice.sparks) {
    const fade = spark.life / JUICE.sparks.duration;
    ctx.globalAlpha = clamp(fade, 0, 1);
    ctx.strokeStyle = spark.color;
    ctx.beginPath();
    ctx.moveTo(spark.x, spark.y);
    ctx.lineTo(spark.x + spark.vx * 0.045 * fade, spark.y + spark.vy * 0.045 * fade);
    ctx.stroke();
  }
  const muzzle = juice.muzzle;
  if (muzzle) {
    ctx.globalAlpha = clamp(0.35 + muzzle.life / muzzle.duration, 0, 1);
    ctx.translate(muzzle.x, muzzle.y);
    ctx.rotate(muzzle.angle);
    ctx.beginPath();
    ctx.moveTo(0, -muzzle.width);
    ctx.lineTo(muzzle.length, 0);
    ctx.lineTo(0, muzzle.width);
    ctx.closePath();
    ctx.fillStyle = muzzle.color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -muzzle.width * 0.4);
    ctx.lineTo(muzzle.length * 0.62, 0);
    ctx.lineTo(0, muzzle.width * 0.4);
    ctx.closePath();
    ctx.fillStyle = '#fff7df';
    ctx.fill();
  }
  ctx.restore();
}

export function drawLkpGhost(ctx, ghost, radius, traceChevron, reducedMotion) {
  if (!ghost) return;
  const fade = ghost.life / JUICE.ghost.fadeDuration;
  const pulse = reducedMotion ? 0 : Math.sin(ghost.time * JUICE.ghost.pulseRate);
  ctx.save();
  ctx.translate(ghost.x, ghost.y);
  ctx.strokeStyle = ghost.alert ? '#fbbf24' : '#67e8f9';
  ctx.globalAlpha = (0.34 + 0.1 * pulse) * fade;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, JUICE.ghost.ringRadius + 2 * pulse, 0, TAU);
  ctx.stroke();
  ctx.rotate(ghost.angle);
  ctx.globalAlpha = 0.78 * fade;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  traceChevron(ctx, radius);
  ctx.stroke();
  ctx.restore();
}
