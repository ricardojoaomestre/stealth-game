import { AIM, BODY_DRAG, CQC, GUARD, INPUT, JUICE, LOOP, MOVEMENT } from './config.js';
import { cameraView, resizeCamera, screenToWorld, updateCamera, updateCameraShake, worldToScreen } from './core/camera.js';
import { createInput } from './core/input.js';
import { segmentAabbTime, TAU } from './core/math.js';
import { drawVisionCone } from './core/vision.js';
import { updateRipples } from './systems/acoustics.js';
import { createGameAudio } from './systems/audioSystem.js';
import { drawDistractions, throwCoin, updateDistractions } from './systems/distractions.js';
import { drawDoors, drawKeycards, interactDoor, KEY_COLORS, solidObstacles, updateDoors } from './systems/doorSystem.js';
import { canTakedown, updateGuards } from './systems/guardAI.js';
import {
  barrelRecoil, consumeHitstop, drawFloorJuice, drawImpactJuice, drawLkpGhost, muzzleDistance,
  updateJuice, updateKnockbacks,
} from './systems/juiceSystem.js';
import { createLevelManager } from './systems/levelManager.js';
import {
  createLightmap, drawEntityShadow, drawLightFixtures, guardDetectionRange, updateConcealment, updateLightSparks,
} from './systems/lightingSystem.js';
import { drawMission, drawMissionBearing, missionEnded, startObjectiveInteraction, updateMission } from './systems/missionSystem.js';
import {
  drawTargets, dropBody, environmentalAction, fireShot, interactEnvironment, isLocked, reload, resolveAim,
  tryTakedown, updateBullets, updateCqcCandidate, updatePlayer,
} from './systems/playerSystem.js';
import {
  drawSecurityCones, drawSecurityDevices, facilityAlarmActive, guardVisionHalfArc, startSabotage, updateSecurity,
} from './systems/securitySystem.js';
import { drawTutorialMarker, tutorialPrompt, updateTutorial } from './systems/tutorialSystem.js';
import { createVisibility, drawPeekSightline, visibilityPath } from './systems/visibilitySystem.js';
import { createHud } from './ui/hud.js';

const canvas = document.querySelector('#game');
const sceneCanvas = document.querySelector('#scene-3d');
const hudArea = document.querySelector('.hud-area');
const ctx = canvas.getContext('2d');
const lightmap = createLightmap(document);
const audio = createGameAudio();
const hud = createHud(document, { audio });
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');
const input = createInput(canvas, {
  onPlayfieldPress: hud.closeDrawer,
  touch: coarse.matches,
  aimFromStick(dx, dy) {
    if (!view.unprojectGround) return;
    const center = worldToScreen(world.player, view);
    const point = screenToWorld({ x: center.x + dx * INPUT.aimStickRadius, y: center.y + dy * INPUT.aimStickRadius }, view);
    return Math.atan2(point.y - world.player.y, point.x - world.player.x);
  },
});
const coarsePortrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
const viewport = { width: window.innerWidth, height: window.innerHeight };
const levels = createLevelManager(viewport);
let world = levels.world;
let view = cameraView(world.camera, motion.matches);
let rotationRequired = false;
let last = null;
let accumulator = 0;
let renderer3D = null;

// Keep the game playable while the static CDN modules load, and on browsers
// without WebGL 2. The 2D canvas always owns pointer input.
import('./render/renderer3D.js').then(({ createRenderer3D }) => {
  renderer3D = createRenderer3D(sceneCanvas, { mobile: coarse.matches || navigator.maxTouchPoints > 0 });
  renderer3D?.resize(viewport, window.devicePixelRatio || 1);
}).catch(error => console.warn('3D renderer unavailable; using Canvas 2D.', error));

function syncAlarmAudio() {
  audio.playAlarmSiren(!rotationRequired && !document.hidden &&
    !missionEnded(world.mission) && facilityAlarmActive(world));
}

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
    hud.resetFrameRate();
    syncAlarmAudio();
  }
}

function showLevel(focus = true) {
  audio.reset();
  world = levels.world;
  world.audio = audio;
  view = cameraView(world.camera, motion.matches);
  input.reset();
  hud.showLevel(levels, focus);
}

function resize() {
  syncRotationPause();
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  const canvasRatio = Math.min(dpr, 2);
  const pixelWidth = Math.round(width * canvasRatio);
  const pixelHeight = Math.round(height * canvasRatio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  renderer3D?.resize({ width, height }, dpr);
  lightmap.resize(width, height);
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
  updateJuice(world, dt);
  if (consumeHitstop(world, dt)) {
    updateCameraShake(world.camera, dt);
    return;
  }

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
      case 'peek':
        if (world.player.draggedBody) dropBody(world);
        break;
      case 'interact':
        if (!interactEnvironment(world) && !startSabotage(world) && !interactDoor(world) &&
            !startObjectiveInteraction(world, moving)) tryTakedown(world);
        break;
      case 'dragBody':
        interactEnvironment(world, 'DRAG');
        break;
      case 'dropBody':
        interactEnvironment(world, 'DROP');
        break;
      case 'lightSwitch':
        interactEnvironment(world, 'SWITCH LIGHT');
        break;
      case 'open':
        if (!interactDoor(world)) startObjectiveInteraction(world, moving, 'INTEL');
        break;
      case 'objective':
        if (!environmentalAction(world) || !interactDoor(world)) startObjectiveInteraction(world, moving);
        break;
      case 'hack':
        startObjectiveInteraction(world, moving, 'SABOTAGE');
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
        fireShot(world, angle);
        break;
      }
    }
  }

  if (missionEnded(world.mission)) return;
  const aiming = input.isAiming();
  const peeking = input.isPeeking();
  const { x, y } = world.player;
  updatePlayer(world, { movement, aiming, peeking, aim: input.getAim(now), view }, dt);
  if (world.juice.hitstopTimer > 0) {
    updateCameraShake(world.camera, dt);
    return;
  }
  updateLightSparks(world, dt);
  updateBullets(world, dt);
  if (world.juice.hitstopTimer > 0) {
    updateCameraShake(world.camera, dt);
    return;
  }
  updateKnockbacks(world, dt);
  updateDistractions(world, dt);
  updateSecurity(world, dt);
  updateGuards(world, dt);
  updateDoors(world, dt);
  updateRipples(world.ripples, dt);
  updateCqcCandidate(world);
  const cameraAiming = aiming && !world.player.lunge;
  const peek = peeking ? world.peekCandidate : null;
  updateCamera(world.camera, world.player, viewport, cameraAiming, dt, peek, solidObstacles(world));
  updateTutorial(world, {
    peeking: !!peek,
    origin: { x: world.player.x + world.camera.peekX, y: world.player.y + world.camera.peekY },
    movement,
    distance: Math.hypot(world.player.x - x, world.player.y - y),
  });
  updateMission(world, dt, moving);
  updateConcealment(world);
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
  ctx.strokeStyle = '#303844';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawWallShadows(walls) {
  ctx.beginPath();
  for (const { x, y, w, h } of walls) ctx.rect(x + 5, y + 7, w, h);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill();
}

function drawWalls(walls, observer, visible) {
  for (const { x, y, w, h, opensAfter } of walls) {
    // Sample just outside the wall: the solid face itself blocks the sight ray.
    const seen = visible({
      x: Math.max(x - 1, Math.min(x + w + 1, observer.x)),
      y: Math.max(y - 1, Math.min(y + h + 1, observer.y)),
    });
    ctx.fillStyle = seen ? '#10131a' : '#090b11';
    ctx.fillRect(x + 2, y + 3, w, h);
    ctx.fillStyle = seen ? (opensAfter ? '#413324' : '#1e222d') : '#10131c';
    ctx.fillRect(x, y, w, h);
    if (!seen) continue;
    ctx.fillStyle = opensAfter ? '#806a48' : '#343c4b';
    ctx.fillRect(x, y, w, 2);
    ctx.fillRect(x, y + 2, 1, h - 2);
  }
}

const guardConeColor = guard => guard.state === 'ALERT' ? '#ef444440' :
  guard.state === 'SUSPICIOUS' ? '#facc143b' : '#d4d4d419';

function drawGuard(guard, world) {
  const stunned = guard.stun > 0 || world.player.lunge?.guard === guard;
  const flashing = guard.hitFlashTimer > 0;
  const alert = guard.state === 'ALERT';
  const suspicious = guard.state === 'SUSPICIOUS';
  const color = stunned ? '#c084fc' : alert ? '#ef4444' : suspicious ? '#fde047' : '#facc15';
  ctx.save();
  ctx.translate(guard.x, guard.y);
  ctx.rotate(guard.angle);
  ctx.beginPath();
  ctx.roundRect(-12, -15, 24, 30, 6);
  ctx.fillStyle = flashing ? '#fff' : '#16161d';
  ctx.fill();
  if (flashing) {
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.roundRect(-10, -13, 20, 26, 5);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = '#25202b';
  ctx.fillRect(4, -9, 6, 18);
  ctx.fillStyle = '#fff3bd';
  ctx.fillRect(9, -6, 2, 12);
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

function drawBody({ x, y, angle, lethal, isInShadow, dragMark, hitFlashTimer }) {
  if (dragMark) {
    ctx.save();
    ctx.translate(dragMark.x, dragMark.y);
    ctx.rotate(dragMark.angle);
    ctx.globalAlpha = 0.6 * dragMark.life / BODY_DRAG.markDuration;
    ctx.strokeStyle = '#59677b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const offset of [-4, 4]) {
      ctx.moveTo(-26, offset);
      ctx.lineTo(-8, offset);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(0, 0, GUARD.radius + 3, 8, 0, 0, TAU);
  const flashing = hitFlashTimer > 0;
  ctx.fillStyle = flashing ? '#fff' : isInShadow ? '#414858' : lethal ? '#7f4b51' : '#756987';
  ctx.fill();
  ctx.strokeStyle = flashing ? '#fff' : '#17171b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawPlayerAim(player, showCone, walls, recoil) {
  const locked = isLocked(player);
  const laserRange = player.radius + (showCone ? 42 : 22);
  const targetX = player.x + laserRange * Math.cos(player.angle);
  const targetY = player.y + laserRange * Math.sin(player.angle);
  let travel = 1;
  for (const wall of walls) travel = Math.min(travel, segmentAabbTime(player.x, player.y, targetX, targetY, wall));
  const dot = laserRange * travel - 2;

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);
  if (showCone) {
    const arc = AIM.coneMin + AIM.coneUnfocused * (1 - player.focus) + player.bloom;
    wedge(0, 0, AIM.coneRange, 0, arc, locked ? 'rgba(74, 222, 128, 0.22)' : 'rgba(56, 189, 248, 0.14)');
  }
  const muzzle = muzzleDistance(player) - recoil;
  if (dot > muzzle) {
    ctx.fillStyle = locked ? '#86efac66' : '#fb718566';
    ctx.fillRect(muzzle, -0.5, dot - muzzle, 1);
    ctx.fillStyle = locked ? '#bbf7d0' : '#fda4af';
    ctx.fillRect(dot - 1.5, -1.5, 3, 3);
  }
  ctx.restore();
}

function traceChevron(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.34, -r * 0.8);
  ctx.quadraticCurveTo(-r * 0.55, -r * 0.92, -r * 0.72, -r * 0.72);
  ctx.lineTo(-r * 0.42, 0);
  ctx.lineTo(-r * 0.72, r * 0.72);
  ctx.quadraticCurveTo(-r * 0.55, r * 0.92, -r * 0.34, r * 0.8);
  ctx.closePath();
}

function drawPlayer(player, recoil, reducedMotion) {
  const { x, y, angle, radius: r, isInShadow, vx, vy, speed } = player;
  ctx.save();
  ctx.translate(x, y);
  ctx.save();
  if (!reducedMotion && speed > 0) {
    // Scale along actual travel, even when the player aims across their strafe.
    const heading = Math.atan2(vy, vx);
    const stretch = JUICE.stretch * Math.min(speed / MOVEMENT.maxRunSpeed, 1);
    ctx.rotate(heading);
    ctx.scale(1 + stretch, 1 / (1 + stretch));
    ctx.rotate(angle - heading);
  } else ctx.rotate(angle);
  traceChevron(ctx, r);
  ctx.fillStyle = isInShadow ? '#405d87' : '#3b82f6';
  ctx.fill();
  ctx.strokeStyle = '#101827';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 0.35, -r * 0.65);
  ctx.lineTo(r * 0.48, 0);
  ctx.lineTo(-r * 0.35, r * 0.65);
  ctx.strokeStyle = isInShadow ? '#9eb6d5' : '#fef3c7';
  ctx.stroke();
  ctx.restore();
  ctx.rotate(angle);
  ctx.fillStyle = player.suppressed ? '#86efac' : '#dbeafe';
  ctx.fillRect(r * 0.66 - recoil, -1.5, muzzleDistance(player) - r * 0.66, 3);
  ctx.restore();
}

function drawLockBrackets({ x, y }, size, locked) {
  const corner = size * 0.38;
  ctx.beginPath();
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    ctx.moveTo(x + sx * (size - corner), y + sy * size);
    ctx.lineTo(x + sx * size, y + sy * size);
    ctx.lineTo(x + sx * size, y + sy * (size - corner));
  }
  ctx.strokeStyle = locked ? '#4ade80' : '#fbbf24';
  ctx.lineWidth = locked ? 2.5 : 1.5;
  ctx.stroke();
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

function drawFlatWorld(options, aim) {
  const { width, height } = viewport;
  const { player, guards, walls, bounds, bodies, mission, ripples, bullets, targets, cqcCandidate, tutorial, juice } = world;
  const { origin, walls: obstacles, sight, forward, contains, training, aiming } = options;
  const recoil = barrelRecoil(juice);
  const visibleGuards = guards.filter(contains);
  const worldViewport = { width: width / view.zoom, height: height / view.zoom };
  ctx.fillStyle = '#080a11';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.scale(view.zoom, view.zoom);
  ctx.translate(-view.x, -view.y);
  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
  ctx.clip();
  ctx.fillStyle = '#242a34';
  ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
  drawGrid(view, worldViewport);
  drawWallShadows(obstacles);
  ctx.restore();
  lightmap.draw(ctx, world.lights, obstacles, { sight, forward, player }, view, viewport);

  ctx.save();
  ctx.clip(sight);
  drawEntityShadow(ctx, player, world.lights, obstacles, player.radius);
  for (const guard of visibleGuards) drawEntityShadow(ctx, guard, world.lights, obstacles, GUARD.radius);
  ctx.restore();

  // The ghost is a remembered position and remains visible after rounding cover.
  drawLkpGhost(ctx, juice.lkpGhost, player.radius, traceChevron, motion.matches);
  drawWalls(walls, origin, contains);
  drawDoors(ctx, world.doors, motion.matches);
  if (!tutorial || tutorial.extractionReady) drawMission(ctx, mission, motion.matches, contains);
  if (training) drawTutorialMarker(ctx, training);

  ctx.save();
  ctx.clip(sight);
  drawFloorJuice(ctx, juice, motion.matches, contains);
  drawSecurityCones(ctx, world, contains);
  for (const guard of visibleGuards) {
    if (guard.stun === 0 && player.lunge?.guard !== guard) {
      drawVisionCone(ctx, guard, obstacles, guardDetectionRange(guard, player), guardVisionHalfArc(world, guard), guardConeColor(guard));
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
  drawPlayerAim(player, aiming && !cqcCandidate && !player.lunge, obstacles, recoil);
  for (const body of bodies) if (contains(body)) drawBody(body);
  drawKeycards(ctx, world.keycards, contains);
  drawSecurityDevices(ctx, world, motion.matches, contains);
  drawTargets(ctx, targets, contains);
  drawLightFixtures(ctx, world, contains, motion.matches);
  for (const guard of visibleGuards) drawGuard(guard, world);
  const target = world.aimTarget;
  if (aiming && target && contains(target) && !target.disabled && !target.destroyed && !cqcCandidate && !player.lunge &&
      (guards.includes(target) || world.security.cameras.includes(target) || targets.includes(target))) {
    drawLockBrackets(target, 44 - player.focus * 24, isLocked(player));
  }
  for (const bullet of bullets) {
    if (contains(bullet)) ring(bullet.x, bullet.y, bullet.lethal ? 3.5 : 2.5, null, 0, '#fef08a');
  }
  drawImpactJuice(ctx, juice);
  if (!missionEnded(mission)) drawDistractions(ctx, world, aim, view, contains);
  ctx.restore();

  drawPlayer(player, recoil, motion.matches);
  drawPeekSightline(ctx, player, origin);
  ctx.restore();
}

function render(now) {
  const { width, height } = viewport;
  if (!width || !height) return;
  const { player, camera, mission, tutorial } = world;
  const reducedMotion = motion.matches;
  const origin = { x: player.x + camera.peekX, y: player.y + camera.peekY };
  const walls = solidObstacles(world);
  const visibility = createVisibility(player, walls, origin);
  const sight = visibilityPath(visibility.forward, visibility.peripheral);
  const aiming = input.isAiming();
  const training = tutorial && !missionEnded(mission) ? tutorialPrompt(world, input.usingTouch) : null;
  const perspective = renderer3D?.available;
  view = cameraView(camera, reducedMotion);
  if (perspective) view = renderer3D.prepareView(view, viewport);
  const aim = input.getAim(now);
  const options = { ...visibility, origin, walls, sight, aiming, aim, training, reducedMotion, now };
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  sceneCanvas.hidden = !perspective;
  if (perspective) {
    renderer3D.draw(world, options, view, viewport);
    ctx.clearRect(0, 0, width, height);
  } else {
    drawFlatWorld(options, aim);
  }
  drawMissionBearing(ctx, world, view, viewport, hud.height(), visibility.contains);
  drawStick(input.sticks.move, 'rgba(59, 130, 246, 0.45)', INPUT.stickRadius, INPUT.sprintThreshold, '#7dd3fc');
  drawStick(input.sticks.aim, 'rgba(250, 204, 21, 0.5)', INPUT.aimStickRadius, input.outerRingFire && INPUT.outerTrigger, '#ef4444');
  hud.update(world, {
    aiming, peeking: input.isPeeking() && !!world.peekCandidate, moving: input.getMovement().tilt > 0,
    quickTap: input.quickTap, outerRingFire: input.outerRingFire, training, touch: input.usingTouch,
  }, levels);
  if (!document.hidden) hud.recordFrame(now);
}

document.addEventListener('visibilitychange', () => {
  last = null;
  accumulator = 0;
  hud.resetFrameRate();
  syncAlarmAudio();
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
  syncAlarmAudio();
  if (!rotationRequired) render(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
