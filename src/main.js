import { AIM, CQC, GUARD, INPUT, LOOP } from './config.js';
import { cameraView, resizeCamera, updateCamera } from './core/camera.js';
import { createInput } from './core/input.js';
import { TAU } from './core/math.js';
import { drawVisionCone } from './core/vision.js';
import { updateRipples } from './systems/acoustics.js';
import { createGameAudio } from './systems/audio.js';
import { drawDistractions, throwCoin, updateDistractions } from './systems/distractions.js';
import { drawDoors, drawKeycards, interactDoor, KEY_COLORS, solidObstacles, updateDoors } from './systems/doorSystem.js';
import { canTakedown, updateGuards } from './systems/guardAI.js';
import { createLevelManager } from './systems/levelManager.js';
import { drawMission, drawMissionBearing, missionEnded, startObjectiveInteraction, updateMission } from './systems/missionSystem.js';
import {
  drawTargets, fireShot, isLocked, reload, resolveAim, tryTakedown, updateBullets, updateCqcCandidate, updatePlayer,
} from './systems/playerSystem.js';
import {
  drawSecurityCones, drawSecurityDevices, guardVisionHalfArc, startSabotage, updateSecurity,
} from './systems/securitySystem.js';
import { drawTutorialMarker, tutorialPrompt, updateTutorial } from './systems/tutorialSystem.js';
import { createVisibility, drawAmbientShadow, drawPeekSightline, drawSightLight, visibilityPath } from './systems/visibilitySystem.js';
import { createHud } from './ui/hud.js';

const canvas = document.querySelector('#game');
const hudArea = document.querySelector('.hud-area');
const ctx = canvas.getContext('2d');
const hud = createHud();
const audio = createGameAudio();
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');
const input = createInput(canvas, { onPlayfieldPress: hud.closeDrawer, touch: coarse.matches });
// Unlock during a gesture, before the simulation consumes an action on the next tick.
window.addEventListener('pointerdown', event => { if (event.pointerType === 'mouse') audio.unlock(); }, true);
window.addEventListener('pointerup', audio.unlock, true);
window.addEventListener('touchend', audio.unlock, { capture: true, passive: true });
window.addEventListener('keydown', audio.unlock, true);
window.addEventListener('click', audio.unlock, true);
const coarsePortrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
const viewport = { width: window.innerWidth, height: window.innerHeight };
const levels = createLevelManager(viewport);
let world = levels.world;
let view = cameraView(world.camera, motion.matches);
let rotationRequired = false;
let last = null;
let accumulator = 0;

function syncRotationPause() {
  const portrait = window.innerHeight > window.innerWidth;
  const paused = coarsePortrait.matches || (portrait && (coarse.matches || navigator.maxTouchPoints > 0));
  if (paused !== rotationRequired) {
    rotationRequired = paused;
    document.documentElement.classList.toggle('rotation-required', paused);
    canvas.inert = hudArea.inert = paused;
    input.reset();
    last = null;
    accumulator = 0;
  }
}

function showLevel(focus = true) {
  world = levels.world;
  view = cameraView(world.camera, motion.matches);
  input.reset();
  hud.showLevel(levels, focus);
}

function resize() {
  syncRotationPause();
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  if (width === viewport.width && height === viewport.height) return;
  resizeCamera(world.camera, viewport, { width, height });
  Object.assign(viewport, { width, height });
  view = cameraView(world.camera, motion.matches);
}

resize();
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
coarse.addEventListener('change', syncRotationPause);
coarsePortrait.addEventListener('change', syncRotationPause);
hud.bind(input.enqueue, {
  select(id) { if (levels.load(id)) showLevel(); },
  next() { if (levels.advance()) showLevel(); },
  replay() { levels.replay(); showLevel(); },
  sandbox(enabled) { levels.setSandbox(enabled); hud.updateSelector(levels); },
}, input.setPeekHeld);
showLevel(false);

function tick(now, dt) {
  const movement = input.getMovement();
  const moving = movement.tilt > 0;
  for (const action of input.drainActions()) {
    if (missionEnded(world.mission) && action.type !== 'reset' && action.type !== 'autoLock') continue;
    switch (action.type) {
      case 'reset':
        levels.replay();
        showLevel();
        return;
      case 'triggerMode':
        input.toggleTrigger();
        break;
      case 'outerRingMode':
        input.toggleOuterRing();
        break;
      case 'autoLock':
        world.player.autoLockEnabled = !world.player.autoLockEnabled;
        if (!world.player.autoLockEnabled) world.aimTarget = null;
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
      case 'interact':
        if (!startSabotage(world) && !interactDoor(world) && !startObjectiveInteraction(world, moving)) tryTakedown(world);
        break;
      case 'open':
        if (!interactDoor(world)) startObjectiveInteraction(world, moving, 'INTEL');
        break;
      case 'objective':
      case 'hack':
        startObjectiveInteraction(world, moving, action.type === 'hack' ? 'SABOTAGE' : undefined);
        break;
      case 'sabotage':
        startSabotage(world);
        break;
      case 'throwCoin':
        throwCoin(world, action.aim, view);
        break;
      case 'fire': {
        // Use the gesture's direction at trigger time, including a fast flick across the ring.
        const { angle } = resolveAim(world, action.aim, view, action.aiming);
        audio.shot(fireShot(world, angle));
        break;
      }
    }
  }

  if (missionEnded(world.mission)) return;
  const aiming = input.isAiming();
  const { x, y } = world.player;
  updatePlayer(world, { movement, aiming, aim: input.getAim(now), view }, dt);
  updateBullets(world, dt, audio.thud);
  updateDistractions(world, dt, audio.clink);
  updateSecurity(world, dt);
  updateGuards(world, dt);
  updateDoors(world, dt);
  updateRipples(world.ripples, dt);
  updateCqcCandidate(world);
  const cameraAiming = aiming && !world.player.lunge;
  const peek = input.isPeeking() ? world.peekCandidate : null;
  updateCamera(world.camera, world.player, viewport, cameraAiming, dt, peek, solidObstacles(world));
  updateTutorial(world, {
    peeking: !!peek,
    origin: { x: world.player.x + world.camera.peekX, y: world.player.y + world.camera.peekY },
    movement,
    distance: Math.hypot(world.player.x - x, world.player.y - y),
  });
  updateMission(world, dt, moving);
  if (missionEnded(world.mission)) {
    levels.recordCompletion();
    hud.updateSelector(levels);
    input.reset();
  }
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

const guardConeColor = guard => guard.state === 'ALERT' ? '#ef444440' :
  guard.state === 'SUSPICIOUS' ? '#facc143b' : '#d4d4d419';

function drawGuard(guard, world) {
  const stunned = guard.stun > 0 || world.player.lunge?.guard === guard;
  const alert = guard.state === 'ALERT';
  const suspicious = guard.state === 'SUSPICIOUS';
  const color = stunned ? '#c084fc' : alert ? '#ef4444' : suspicious ? '#fde047' : '#facc15';
  ctx.save();
  ctx.translate(guard.x, guard.y);
  ctx.rotate(guard.angle);
  ring(0, 0, GUARD.radius, '#0f0f12', 2, color);
  ctx.fillStyle = '#18181b';
  ctx.fillRect(4, -2, 9, 4);
  if (guard.rank === 'LIEUTENANT') {
    ctx.fillStyle = KEY_COLORS.RED;
    ctx.fillRect(-10, -5, 5, 10);
  }
  ctx.restore();

  if (!stunned && (alert || suspicious)) {
    ctx.save();
    ctx.translate(guard.x, guard.y - GUARD.radius - 11);
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#18181b';
    ctx.strokeText(alert ? '!' : '?', 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(alert ? '!' : '?', 0, 0);
    if (suspicious) {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(-8, 8, 16, 3);
      ctx.fillStyle = color;
      ctx.fillRect(-8, 8, 16 * guard.suspicion, 3);
    }
    ctx.restore();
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

function drawStick(stick, color, r, threshold, highlight) {
  if (stick.id === null) return;
  ring(stick.x, stick.y, r, 'rgba(255,255,255,0.22)', 2);
  if (threshold) {
    const active = stick.magnitude >= threshold;
    ctx.setLineDash([6, 4]);
    ring(stick.x, stick.y, r * threshold, active ? highlight : `${highlight}88`, active ? 3.5 : 2);
    ctx.setLineDash([]);
  }
  ring(stick.x + stick.dx * r * stick.magnitude, stick.y + stick.dy * r * stick.magnitude, 18, null, 0, color);
}

function render(now) {
  const { width, height } = viewport;
  if (!width || !height) return;
  const { player, guards, walls, bounds, bodies, mission, ripples, bullets, targets, cqcCandidate, camera, tutorial } = world;
  const origin = { x: player.x + camera.peekX, y: player.y + camera.peekY };
  const obstacles = solidObstacles(world);
  const { forward, peripheral, contains } = createVisibility(player, obstacles, origin);
  const sight = visibilityPath(forward, peripheral);
  const training = tutorial && !missionEnded(mission) ? tutorialPrompt(world, input.usingTouch) : null;
  const aiming = input.isAiming();
  view = cameraView(camera, motion.matches);
  const worldViewport = { width: width / view.zoom, height: height / view.zoom };
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.fillStyle = '#0f0f12';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.scale(view.zoom, view.zoom);
  ctx.translate(-view.x, -view.y);
  ctx.fillStyle = '#19191f';
  ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
  drawGrid(view, worldViewport);
  drawAmbientShadow(ctx, view, worldViewport);
  drawSightLight(ctx, visibilityPath(forward), origin, view, worldViewport);
  drawSightLight(ctx, visibilityPath(peripheral), player, view, worldViewport, true);
  for (const wall of walls) {
    const lit = contains({ x: Math.max(wall.x - 1, Math.min(wall.x + wall.w + 1, player.x)),
      y: Math.max(wall.y - 1, Math.min(wall.y + wall.h + 1, player.y)) });
    ctx.fillStyle = wall.opensAfter ? '#413324' : lit ? '#292b34' : '#1a1b22';
    ctx.strokeStyle = wall.opensAfter ? '#a48654' : lit ? '#575b6c' : '#373a47';
    ctx.lineWidth = 2;
    ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
    ctx.strokeRect(wall.x, wall.y, wall.w, wall.h);
  }
  drawDoors(ctx, world.doors, motion.matches);
  if (!tutorial || tutorial.extractionReady) drawMission(ctx, mission, motion.matches);
  if (training) drawTutorialMarker(ctx, training);

  ctx.save();
  ctx.clip(sight);
  drawSecurityCones(ctx, world, contains);
  const visibleGuards = guards.filter(contains);
  for (const guard of visibleGuards) {
    if (guard.stun === 0 && player.lunge?.guard !== guard) {
      drawVisionCone(ctx, guard, obstacles, guard.visionRange ?? GUARD.visionRange, guardVisionHalfArc(world, guard), guardConeColor(guard));
    }
    if (canTakedown(guard) && player.lunge?.guard !== guard) {
      const active = guard === cqcCandidate;
      wedge(guard.x, guard.y, CQC.reach, guard.angle + Math.PI, CQC.halfArc,
        active ? '#38bdf855' : '#38bdf818', active ? '#7dd3fcaa' : undefined);
    }
  }
  for (const wave of ripples) {
    if (!contains(wave)) continue;
    ctx.globalAlpha = (1 - wave.radius / wave.maxRadius) * 0.8;
    ring(wave.x, wave.y, wave.radius, wave.color, 2);
  }
  ctx.globalAlpha = 1;
  for (const body of bodies) if (contains(body)) drawBody(body);
  drawKeycards(ctx, world.keycards, contains);
  drawSecurityDevices(ctx, world, motion.matches, contains);
  drawTargets(ctx, targets, contains);
  for (const guard of visibleGuards) drawGuard(guard, world);
  const target = world.aimTarget;
  if (aiming && target && contains(target) && !target.disabled && !target.destroyed && !cqcCandidate && !player.lunge &&
      (guards.includes(target) || world.security.cameras.includes(target) || targets.includes(target))) {
    const locked = isLocked(player);
    ring(target.x, target.y, 44 - player.focus * 24, locked ? '#4ade80' : '#fbbf24', locked ? 2.5 : 1.5);
  }
  for (const bullet of bullets) {
    if (contains(bullet)) ring(bullet.x, bullet.y, bullet.lethal ? 3.5 : 2.5, null, 0, '#fef08a');
  }
  if (!missionEnded(mission)) drawDistractions(ctx, world, input.getAim(now), view, contains);
  ctx.restore();

  drawPlayer(player, aiming && !cqcCandidate && !player.lunge);
  drawPeekSightline(ctx, player, origin);
  ctx.restore();

  drawMissionBearing(ctx, world, view, viewport, hud.height());
  drawStick(input.sticks.move, 'rgba(59, 130, 246, 0.45)', INPUT.stickRadius, INPUT.sprintThreshold, '#7dd3fc');
  drawStick(input.sticks.aim, 'rgba(250, 204, 21, 0.5)', INPUT.aimStickRadius, input.outerRingFire && INPUT.outerTrigger, '#ef4444');
  hud.update(world, {
    aiming, peeking: input.isPeeking() && !!world.peekCandidate, moving: input.getMovement().tilt > 0,
    quickTap: input.quickTap, outerRingFire: input.outerRingFire, training, touch: input.usingTouch,
  }, levels);
}

document.addEventListener('visibilitychange', () => {
  last = null;
  accumulator = 0;
});

function frame(now) {
  syncRotationPause();
  const dt = rotationRequired || last === null ? 0 : Math.min((now - last) / 1000, LOOP.maxFrame);
  last = now;
  accumulator += dt;
  while (accumulator >= LOOP.step) {
    tick(now, LOOP.step);
    accumulator -= LOOP.step;
  }
  if (!rotationRequired) render(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
