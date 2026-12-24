// Canvas 2D helpers for scenario actors. Integrator should call drawScenarioActors
// from drawFlatWorld; this module does not import Three.js.

const TAU = Math.PI * 2;

function seen(visible, point) {
  return !visible || visible(point);
}

function detectorCenter(det) {
  return { x: (det.x ?? 0) + (det.w ?? 0) / 2, y: (det.y ?? 0) + (det.h ?? 0) / 2 };
}

function drawPerson(ctx, actor, fill, trim, radius) {
  const r = radius ?? actor.radius ?? 14;
  ctx.save();
  ctx.translate(actor.x, actor.y);
  ctx.rotate(actor.angle ?? 0);
  ctx.beginPath();
  ctx.roundRect(-r * 0.72, -r * 0.9, r * 1.44, r * 1.8, 5);
  ctx.fillStyle = '#16161d';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-r * 0.58, -r * 0.74, r * 1.16, r * 1.48, 4);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.fillStyle = trim;
  ctx.fillRect(r * 0.22, -r * 0.42, r * 0.28, r * 0.84);
  ctx.restore();
}

export function drawMetalDetectors(ctx, world, visible) {
  for (const det of world?.metalDetectors ?? []) {
    if (!det || !Number.isFinite(det.x) || !Number.isFinite(det.y)) continue;
    const center = detectorCenter(det);
    if (!seen(visible, center)) continue;
    const w = det.w ?? 24, h = det.h ?? 24;
    ctx.save();
    ctx.strokeStyle = '#9fb0c4';
    ctx.lineWidth = 3;
    ctx.strokeRect(det.x + 1.5, det.y + 1.5, Math.max(0, w - 3), Math.max(0, h - 3));
    ctx.fillStyle = '#67e8f9';
    if (w >= h) {
      ctx.fillRect(det.x, det.y, 4, h);
      ctx.fillRect(det.x + w - 4, det.y, 4, h);
    } else {
      ctx.fillRect(det.x, det.y, w, 4);
      ctx.fillRect(det.x, det.y + h - 4, w, 4);
    }
    ctx.restore();
  }
}

export function drawDroppedWeapon(ctx, world, visible) {
  const weapon = world?.droppedWeapon;
  if (!weapon || !Number.isFinite(weapon.x) || !Number.isFinite(weapon.y) || !seen(visible, weapon)) return;
  ctx.save();
  ctx.translate(weapon.x, weapon.y);
  ctx.rotate(weapon.angle ?? 0.4);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-8, -2.5, 14, 5);
  ctx.fillStyle = '#d1a461';
  ctx.fillRect(-3, -1.6, 8, 3.2);
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(-9, -1.2, 4, 6);
  ctx.restore();
}

export function drawHostages(ctx, world, visible) {
  for (const hostage of world?.hostages ?? []) {
    if (!hostage || !Number.isFinite(hostage.x) || !Number.isFinite(hostage.y) || !seen(visible, hostage)) continue;
    const fill = hostage.following ? '#e8c9a4' : hostage.freed ? '#d4b896' : '#b89a78';
    drawPerson(ctx, hostage, fill, '#f3e6d4', hostage.radius ?? 14);
    if (hostage.following) {
      ctx.save();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hostage.x, hostage.y, (hostage.radius ?? 14) + 5, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function drawVip(ctx, world, visible) {
  const vip = world?.vip;
  if (!vip || vip.state === 'dead' || !Number.isFinite(vip.x) || !Number.isFinite(vip.y) || !seen(visible, vip)) return;
  drawPerson(ctx, vip, '#2a3548', '#d4af37', vip.radius ?? 16);
  const r = (vip.radius ?? 16) + 6;
  ctx.save();
  ctx.strokeStyle = '#f5d76e';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(vip.x, vip.y - r);
  ctx.lineTo(vip.x + r, vip.y);
  ctx.lineTo(vip.x, vip.y + r);
  ctx.lineTo(vip.x - r, vip.y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function drawScenarioActors(ctx, world, visible) {
  if (!ctx || !world) return;
  drawMetalDetectors(ctx, world, visible);
  drawDroppedWeapon(ctx, world, visible);
  drawHostages(ctx, world, visible);
  drawVip(ctx, world, visible);
}
