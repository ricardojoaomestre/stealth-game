import { CHECKPOINT } from '../config.js';
import { circleAabb } from '../core/math.js';
import { raiseFacilityAlarm } from './securitySystem.js';

const overlaps = (player, gate) => !!circleAabb(player.x, player.y, player.radius, gate);

export function updateCheckpoint(world, dt) {
  const { player } = world;
  for (const gate of world.metalDetectors ?? []) {
    gate.cooldown = Math.max(0, (gate.cooldown ?? 0) - dt);
    const inside = overlaps(player, gate);
    if (inside && player.armed !== false && !gate.tripped && gate.cooldown <= 0) {
      raiseFacilityAlarm(world, player, 'alarm');
      gate.tripped = true;
      gate.cooldown = CHECKPOINT.rearm;
    }
    if (!inside) gate.tripped = false;
  }
}

export function drawCheckpoint(ctx, world, visible) {
  for (const gate of world.metalDetectors ?? []) {
    const center = { x: gate.x + gate.w / 2, y: gate.y + gate.h / 2 };
    if (visible && !visible(center) && !visible(gate)) continue;
    ctx.save();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.strokeRect(gate.x, gate.y, gate.w, gate.h);
    ctx.fillStyle = '#fbbf2433';
    ctx.fillRect(gate.x, gate.y, gate.w, gate.h);
    ctx.restore();
  }
}
