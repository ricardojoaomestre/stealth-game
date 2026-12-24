import { CQC, GUARD, JUICE, VIP } from '../config.js';
import { damp, lerpAngle, moveCircle } from '../core/math.js';
import { visionSample } from '../core/vision.js';
import { clearGuardDoorway, guardObstacles, movementObstacles, solidObstacles } from './doorSystem.js';
import { guardRoute } from './guardNavigation.js';
import { flashHit, knockBack } from './juiceSystem.js';
import { compromiseMission, missionEnded } from './missionSystem.js';
import { facilityAlarmActive } from './securitySystem.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const liveVip = world => world.vip && world.vip.state !== 'dead' ? world.vip : null;

function vipSeesPlayer(world, vip) {
  const range = vip.visionRange ?? GUARD.visionRange;
  const halfArc = vip.visionHalfAngle ?? GUARD.visionHalfArc;
  return !!visionSample(vip, world.player, solidObstacles(world), range, halfArc);
}

function walkVip(world, vip, route, speed, dt) {
  while (route.length && dt > 0) {
    const point = route[0];
    const dx = point.x - vip.x, dy = point.y - vip.y;
    const gap = Math.hypot(dx, dy);
    if (gap <= 1) {
      vip.x = point.x;
      vip.y = point.y;
      route.shift();
      continue;
    }
    const step = Math.min(dt, gap / speed);
    const ratio = (speed * step) / gap;
    const doorway = clearGuardDoorway(world, vip, vip.x + dx * ratio, vip.y + dy * ratio, point);
    if (doorway !== 'clear') {
      vip.vx = vip.vy = vip.speed = vip.pace = 0;
      return;
    }
    vip.angle = lerpAngle(vip.angle ?? 0, Math.atan2(dy, dx), damp(GUARD.trackingTurn, step));
    const body = {
      x: vip.x, y: vip.y, radius: vip.radius,
      vx: dx / gap * speed, vy: dy / gap * speed,
    };
    moveCircle(body, movementObstacles(world), step);
    if (Math.hypot(body.x - vip.x, body.y - vip.y) < 1e-4) {
      vip.vx = vip.vy = vip.speed = 0;
      return;
    }
    vip.x = body.x;
    vip.y = body.y;
    vip.vx = body.vx;
    vip.vy = body.vy;
    vip.speed = Math.hypot(vip.vx, vip.vy);
    dt -= step;
  }
  if (!route.length) vip.vx = vip.vy = vip.speed = 0;
}

function fleeVip(world, vip, dt) {
  const goal = vip.escape;
  if (!goal) return;
  const planner = { x: vip.x, y: vip.y, state: 'PATROL' };
  const walls = guardObstacles(world, planner);
  const shift = vip.routeGoal ? distance(vip.routeGoal, goal) : Infinity;
  if (!vip.route || shift > 1 || (!vip.route.length && distance(vip, goal) > 1)) {
    vip.route = guardRoute(vip, goal, walls);
    vip.routeGoal = { x: goal.x, y: goal.y };
  }
  walkVip(world, vip, vip.route, VIP.fleeSpeed, dt);
  if (distance(vip, goal) <= VIP.escapeReach && world.mission && !missionEnded(world.mission)) {
    compromiseMission(world.mission, 'vip');
  }
}

export function killVip(world, vip = liveVip(world), lethal = true) {
  if (!vip || vip.state === 'dead') return null;
  vip.state = 'dead';
  vip.seesPlayer = false;
  vip.vx = vip.vy = vip.speed = 0;
  const body = { x: vip.x, y: vip.y, angle: vip.angle ?? 0, lethal, sourceVip: vip };
  (world.bodies ??= []).push(body);
  if (world.mission && lethal) world.mission.metrics.kills++;
  return body;
}

export function hitVip(world, vip, bullet, direction, origin, withinDamageRange) {
  if (vip.koTimer > 0) return;
  const close = Math.hypot(vip.x - origin.x, vip.y - origin.y) <= CQC.reach;
  if ((bullet.lethal || close) && withinDamageRange) {
    flashHit(vip);
    knockBack(vip, direction);
    vip.koTimer = JUICE.koStagger;
    vip.koAngle = direction;
    vip.seesPlayer = false;
    vip.vx = vip.vy = vip.speed = 0;
    return;
  }
  knockBack(vip, direction);
  vip.seesPlayer = true;
  vip.state = 'flee';
}

export function updateVip(world, dt) {
  const vip = liveVip(world);
  if (!vip || (world.mission && missionEnded(world.mission))) return;
  if (vip.koTimer > 0) return;
  vip.seesPlayer = vipSeesPlayer(world, vip);
  if (vip.state !== 'flee' && (vip.seesPlayer || facilityAlarmActive(world))) vip.state = 'flee';
  if (vip.state === 'flee') fleeVip(world, vip, dt);
}

export function drawVip(ctx, world, visible) {
  const vip = liveVip(world);
  if (!vip || (visible && !visible(vip))) return;
  ctx.beginPath();
  ctx.arc(vip.x, vip.y, vip.radius, 0, Math.PI * 2);
  ctx.fillStyle = vip.state === 'flee' ? '#fb7185' : '#c4b5fd';
  ctx.fill();
}
