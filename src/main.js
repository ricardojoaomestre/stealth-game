import { AIM, CQC, GUARD, INPUT, LOOP } from './config.js';
import { cameraView, updateCamera } from './core/camera.js';
import { createInput } from './core/input.js';
import { angleDiff, segmentAabbTime, TAU } from './core/math.js';
import { createScenario } from './entities/level.js';
import { createCoinAudio, updateRipples } from './systems/acoustics.js';
import { drawDistractions, throwCoin, updateDistractions } from './systems/distractions.js';
import { canTakedown, updateGuards } from './systems/guardAI.js';
import { drawMission, drawMissionBearing, missionEnded, updateMission } from './systems/missionSystem.js';
import {
  fireShot, isLocked, reload, resolveAim, tryTakedown, updateBullets, updateCqcCandidate, updatePlayer,
} from './systems/playerSystem.js';
import { createHud } from './ui/hud.js';

const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const hud = createHud();
const coinAudio = createCoinAudio();
const input = createInput(canvas, { onPlayfieldPress: hud.closeDrawer, onThrowGesture: coinAudio.unlock });
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
let world = createScenario(viewport);
let view = cameraView(world.camera, motion.matches);

function resize() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  world.camera.x += (viewport.width - width) / 2;
  world.camera.y += (viewport.height - height) / 2;
  Object.assign(viewport, { width, height });
  view = cameraView(world.camera, motion.matches);
}

resize();
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);
hud.bind(input.enqueue);

function tick(now, dt) {
  for (const action of input.drainActions()) {
    if (missionEnded(world.mission) && action.type !== 'reset') continue;
    switch (action.type) {
      case 'reset':
        world = createScenario(viewport, { suppressed: world.player.suppressed });
        view = cameraView(world.camera, motion.matches);
        input.reset();
        return;
      case 'triggerMode':
        input.toggleTrigger();
        break;
      case 'suppressor':
        world.player.suppressed = !world.player.suppressed;
        break;
      case 'reload':
        reload(world);
        break;
      case 'takedown':
        tryTakedown(world);
        break;
      case 'throwCoin':
        throwCoin(world, action.aim, view);
        break;
      case 'fire': {
        // Use the gesture's direction at trigger time, including a fast flick across the ring.
        const { angle } = resolveAim(world, action.aim, input.getMovement(), view);
        fireShot(world, angle);
        break;
      }
    }
  }

  if (missionEnded(world.mission)) return;
  const aiming = input.isAiming();
  const movement = input.getMovement();
  updatePlayer(world, { movement, aiming, aim: input.getAim(now), view }, dt);
  updateGuards(world, dt);
  updateBullets(world, dt);
  updateDistractions(world, dt, coinAudio.clink);
  updateRipples(world.ripples, dt);
  updateCqcCandidate(world);
  updateCamera(world.camera, world.player, viewport, aiming && !world.player.lunge, dt);
  updateMission(world, dt, movement.tilt > 0);
  if (missionEnded(world.mission)) input.reset();
}

function ring(x, y, radius, stroke, weight = 1, fill) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
}

function wedge(x, y, range, direction, halfArc, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, range, direction - halfArc, direction + halfArc);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawGrid({ x, y }, { width, height }) {
  const spacing = 60;
  ctx.beginPath();
  for (let gx = Math.ceil(x / spacing) * spacing; gx < x + width; gx += spacing) {
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + height);
  }
  for (let gy = Math.ceil(y / spacing) * spacing; gy < y + height; gy += spacing) {
    ctx.moveTo(x, gy);
    ctx.lineTo(x + width, gy);
  }
  ctx.strokeStyle = '#202027';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawVision(guard, walls) {
  const { x, y, angle } = guard;
  const { visionRange: range, visionHalfArc: arc } = GUARD;
  const rays = Array.from({ length: 17 }, (_, i) => -arc + i * arc / 8);
  for (const wall of walls) {
    for (const cx of [wall.x, wall.x + wall.w]) {
      for (const cy of [wall.y, wall.y + wall.h]) {
        const offset = angleDiff(angle, Math.atan2(cy - y, cx - x));
        if (Math.abs(offset) + 1e-4 < arc) rays.push(offset - 1e-4, offset + 1e-4);
      }
    }
  }
  rays.sort((a, b) => a - b);
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (const offset of rays) {
    const dx = Math.cos(angle + offset) * range;
    const dy = Math.sin(angle + offset) * range;
    let t = 1;
    for (const wall of walls) t = Math.min(t, segmentAabbTime(x, y, x + dx, y + dy, wall));
    ctx.lineTo(x + dx * t, y + dy * t);
  }
  ctx.closePath();
  ctx.fillStyle = guard.alert > 0.5 ? '#ef444440' : guard.state === 'ALERT' ? '#fb923c40' : '#facc1425';
  ctx.fill();
}

function drawGuard(guard, world) {
  const stunned = guard.stun > 0 || world.player.lunge?.guard === guard;
  const color = stunned ? '#c084fc' : guard.alert > 0.5 ? '#ef4444' : guard.state === 'ALERT' ? '#fb923c' : '#facc15';
  ctx.save();
  ctx.translate(guard.x, guard.y);
  ctx.rotate(guard.angle);
  ring(0, 0, GUARD.radius, '#0f0f12', 2, color);
  ctx.fillStyle = '#18181b';
  ctx.fillRect(4, -2, 9, 4);
  ctx.restore();

  if (guard === world.aimTarget && !world.cqcCandidate && !world.player.lunge) {
    const locked = isLocked(world.player);
    ring(guard.x, guard.y, 44 - world.player.focus * 24, locked ? '#4ade80' : '#fbbf24', locked ? 2.5 : 1.5);
  }
}

function drawBody({ x, y, angle, lethal }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(0, 0, GUARD.radius + 3, 8, 0, 0, TAU);
  ctx.fillStyle = lethal ? '#7f4b51' : '#756987';
  ctx.fill();
  ctx.strokeStyle = '#17171b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawPlayer(player, showCone) {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);
  if (showCone) {
    const locked = isLocked(player);
    const arc = AIM.coneMin + AIM.coneUnfocused * (1 - player.focus) + player.bloom;
    wedge(0, 0, AIM.coneRange, 0, arc, locked ? 'rgba(74, 222, 128, 0.22)' : 'rgba(56, 189, 248, 0.14)');

    ctx.beginPath();
    for (const edge of [-arc, arc]) {
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(edge) * AIM.coneRange, Math.sin(edge) * AIM.coneRange);
    }
    ctx.strokeStyle = locked ? 'rgba(74, 222, 128, 0.7)' : 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ring(0, 0, player.radius, null, 0, '#3b82f6');
  ctx.fillStyle = '#e4e4e7';
  ctx.fillRect(player.radius - 2, -3, 10, 6);
  if (player.suppressed) {
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(player.radius + 8, -4, 12, 8);
  }
  ctx.restore();
}

function drawStick(stick, color, triggerRing) {
  if (stick.id === null) return;
  const r = INPUT.stickRadius;
  ring(stick.x, stick.y, r * 0.85, 'rgba(255,255,255,0.22)', 2);
  if (triggerRing) {
    const armed = stick.magnitude >= INPUT.outerTrigger;
    ctx.setLineDash([6, 4]);
    ring(stick.x, stick.y, r * INPUT.outerTrigger, armed ? '#ef4444' : 'rgba(239, 68, 68, 0.55)', armed ? 3.5 : 2);
    ctx.setLineDash([]);
  }
  ring(stick.x + stick.dx * r * stick.tilt, stick.y + stick.dy * r * stick.tilt, 18, null, 0, color);
}

function render(now) {
  const { width, height } = viewport;
  const { player, guards, walls, bounds, bodies, mission, ripples, bullets, cqcCandidate } = world;
  view = cameraView(world.camera, motion.matches);
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.fillStyle = '#0f0f12';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(-view.x, -view.y);
  ctx.fillStyle = '#19191f';
  ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
  drawGrid(view, viewport);
  for (const guard of guards) {
    if (guard.stun === 0 && player.lunge?.guard !== guard) drawVision(guard, walls);
    if (canTakedown(guard) && player.lunge?.guard !== guard) {
      const active = guard === cqcCandidate;
      wedge(guard.x, guard.y, CQC.reach, guard.angle + Math.PI, CQC.halfArc,
        active ? '#38bdf855' : '#38bdf818', active ? '#7dd3fcaa' : undefined);
    }
  }
  for (const wave of ripples) {
    ctx.globalAlpha = (1 - wave.radius / wave.maxRadius) * 0.8;
    ring(wave.x, wave.y, wave.radius, wave.color, 2);
  }
  ctx.globalAlpha = 1;
  for (const wall of walls) {
    ctx.fillStyle = '#2c2c34';
    ctx.strokeStyle = '#626272';
    ctx.lineWidth = 2;
    ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
    ctx.strokeRect(wall.x, wall.y, wall.w, wall.h);
  }
  drawMission(ctx, mission, motion.matches);
  for (const body of bodies) drawBody(body);
  for (const guard of guards) drawGuard(guard, world);
  for (const bullet of bullets) ring(bullet.x, bullet.y, bullet.lethal ? 3.5 : 2.5, null, 0, '#fef08a');
  drawPlayer(player, !cqcCandidate && !player.lunge);
  if (!missionEnded(mission)) drawDistractions(ctx, world, input.getAim(now), view);
  ctx.restore();

  drawMissionBearing(ctx, world, view, viewport);
  drawStick(input.sticks.move, 'rgba(59, 130, 246, 0.45)', false);
  drawStick(input.sticks.aim, 'rgba(250, 204, 21, 0.5)', !input.quickTap);
  hud.update(world, { aiming: input.isAiming(), quickTap: input.quickTap });
}

let last = null;
let accumulator = 0;
document.addEventListener('visibilitychange', () => {
  last = null;
  accumulator = 0;
});

function frame(now) {
  if (last !== null) accumulator += Math.min((now - last) / 1000, LOOP.maxFrame);
  last = now;
  while (accumulator >= LOOP.step) {
    tick(now, LOOP.step);
    accumulator -= LOOP.step;
  }
  render(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
