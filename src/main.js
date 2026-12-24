import { AIM, BODY_DRAG, CQC, GUARD, INPUT, JUICE, LOOP, MOVEMENT, SOUND } from './config.js';
import { cameraView, resizeCamera, screenToWorld, updateCamera, updateCameraShake, worldToScreen } from './core/camera.js';
import { createInput } from './core/input.js';
import { TAU } from './core/math.js';
import { drawVisionCone } from './core/vision.js';
import { FACING_RING_SEGMENTS, FACING_RING_THICKNESS, facingRingRadius, facingRingStyle, facingRingTip } from './render/facingRing.js';
import { drawScenarioActors } from './render/scenarioDraw.js';
import { isSoundPulse, updateRipples } from './systems/acoustics.js';
import { createAudioManager } from './systems/audioSystem.js';
import { drawDistractions, throwCoin, updateDistractions } from './systems/distractions.js';
import { updateCheckpoint } from './systems/checkpointSystem.js';
import { drawDoors, drawKeycards, KEY_COLORS, solidObstacles, updateDoors } from './systems/doorSystem.js';
import { updateEscort } from './systems/escortSystem.js';
import { canTakedown, updateGuards } from './systems/guardAI.js';
import {
  barrelRecoil, consumeHitstop, drawFloorJuice, drawImpactJuice, drawLkpGhost, muzzleDistance,
  updateJuice, updateKnockbacks,
} from './systems/juiceSystem.js';
import { createLevelManager } from './systems/levelManager.js';
import {
  createLightmap, drawEntityShadow, drawLightFixtures, guardDetectionRange, updateConcealment, updateLightSparks,
} from './systems/lightingSystem.js';
import { drawMission, drawMissionBearing, missionEnded, updateMission } from './systems/missionSystem.js';
import {
  drawTargets, dropBody, fireShot, interactContext, isLocked, reload, resolveAim,
  updateBullets, updateCqcCandidate, updateKoStaggers, updatePlayer,
} from './systems/playerSystem.js';
import {
  drawSecurityCones, drawSecurityDevices, facilityAlarmActive, guardVisionHalfArc, updateSecurity,
} from './systems/securitySystem.js';
import { drawTutorialMarker, tutorialPrompt, updateTutorial } from './systems/tutorialSystem.js';
import { updateVip } from './systems/vipSystem.js';
import { createVisibility, drawPeekSightline, visibilityPath } from './systems/visibilitySystem.js';
import { createHud } from './ui/hud.js';

const canvas = document.querySelector('#game');
const sceneCanvas = document.querySelector('#scene-3d');
const hudArea = document.querySelector('.hud-area');
const ctx = canvas.getContext('2d');
const lightmap = createLightmap(document);
const audio = createAudioManager();
const hud = createHud(document, { audio });
const debugMode = new URLSearchParams(location.search).get('debug') === 'true';
hud.setDebug(debugMode);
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
let screen = 'lobby';
let pendingStart = null;

const isMobile = () => coarse.matches || navigator.maxTouchPoints > 0;
const isPortrait = () => window.innerHeight > window.innerWidth;
const needsLandscape = () => isMobile() && isPortrait();

function preventMobileZoom() {
  const block = event => event.preventDefault();
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
  let lastTouchEnd = 0;
  document.addEventListener('touchend', event => {
    const now = Date.now();
    if (now - lastTouchEnd <= 320) event.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });
}
preventMobileZoom();

const loadingScreen = document.querySelector('#loading-screen');

function hideLoadingScreen() {
  if (!loadingScreen || loadingScreen.hidden) return;
  loadingScreen.hidden = true;
  loadingScreen.setAttribute('aria-busy', 'false');
}

function splashReady() {
  return new Promise(resolve => {
    const image = new Image();
    image.onload = image.onerror = () => resolve();
    image.src = 'assets/splash.jpeg';
  });
}

// Keep the game playable while the static CDN modules load, and on browsers
// without WebGL 2. The 2D canvas always owns pointer input.
const rendererBoot = import('./render/renderer3D.js').then(({ createRenderer3D }) => {
  renderer3D = createRenderer3D(sceneCanvas, { mobile: coarse.matches || navigator.maxTouchPoints > 0 });
  renderer3D?.resize(viewport, window.devicePixelRatio || 1);
}).catch(error => console.warn('3D renderer unavailable; using Canvas 2D.', error));
import('./render/presencePortrait.js').then(({ paintPresencePortrait }) => {
  paintPresencePortrait(document.querySelector('.presence-portrait'));
}).catch(() => {});

function syncAlarmAudio() {
  audio.playAlarmSiren(screen === 'play' && !rotationRequired && !hud.overlayOpen && !document.hidden &&
    !missionEnded(world.mission) && facilityAlarmActive(world));
}

function syncRotationPause() {
  if (screen !== 'play') {
    if (rotationRequired) {
      rotationRequired = false;
      document.documentElement.classList.remove('rotation-required');
      canvas.inert = hudArea.inert = false;
    }
    const waiting = screen === 'awaiting' && needsLandscape();
    document.documentElement.classList.toggle('awaiting-landscape', waiting);
    if (screen === 'awaiting' && !needsLandscape() && pendingStart) {
      const start = pendingStart;
      pendingStart = null;
      document.documentElement.classList.remove('awaiting-landscape');
      start();
    }
    return;
  }
  document.documentElement.classList.remove('awaiting-landscape');
  const portrait = window.innerHeight > window.innerWidth;
  const paused = coarsePortrait.matches || (portrait && isMobile());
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
  screen = 'play';
  hud.showPlay();
  hud.showLevel(levels, focus);
}

function showLobby() {
  screen = 'lobby';
  pendingStart = null;
  document.documentElement.classList.remove('awaiting-landscape', 'rotation-required');
  canvas.inert = hudArea.inert = false;
  input.reset();
  audio.reset();
  hud.showLobby(levels);
  syncAlarmAudio();
}

function requestPlay(start) {
  if (needsLandscape()) {
    screen = 'awaiting';
    pendingStart = start;
    hud.showLobby(levels);
    document.documentElement.classList.add('awaiting-landscape');
    return;
  }
  start();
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
hud.setSettingsListener(() => {
  input.reset();
  last = null;
  accumulator = 0;
  syncAlarmAudio();
});
hud.bind(input.enqueue, {
  select(id) { requestPlay(() => { if (levels.load(id)) showLevel(); }); },
  next() { requestPlay(() => { if (levels.advance()) showLevel(); }); },
  replay() { requestPlay(() => { levels.replay(); showLevel(); }); },
  sandbox(enabled) { levels.setSandbox(enabled); hud.updateSelector(levels); },
  startNew(options) { requestPlay(() => { levels.startNew(options); showLevel(); }); },
  loadGame() { if (levels.hasSave) requestPlay(() => { levels.loadReached(); showLevel(); }); },
  skipTutorial() { requestPlay(() => { if (levels.skipTutorial()) showLevel(); }); },
  lobby() { showLobby(); },
}, input.setPeekHeld, input.setRunHeld);
showLobby();
Promise.race([
  Promise.all([splashReady(), rendererBoot]),
  new Promise(resolve => setTimeout(resolve, 2500)),
]).then(hideLoadingScreen);

function tick(now, dt) {
  if (screen !== 'play' || hud.overlayOpen) return;
  updateJuice(world, dt);
  if (consumeHitstop(world, dt)) {
    updateCameraShake(world.camera, dt);
    return;
  }

  const movement = input.getMovement();
  const moving = movement.tilt > 0;
  for (const action of input.drainActions()) {
    if (missionEnded(world.mission) && !['reset', 'autoLock', 'triggerMode', 'outerRingMode', 'suppressor'].includes(action.type)) continue;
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
      case 'peek':
        if (world.player.draggedBody) dropBody(world);
        break;
      case 'interact':
      case 'interactSecondary':
        interactContext(world, moving, action.type === 'interactSecondary');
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
  updateEscort(world, dt);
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
  updateKoStaggers(world, dt);
  updateDistractions(world, dt);
  updateSecurity(world, dt);
  updateGuards(world, dt);
  updateVip(world, dt);
  updateDoors(world, dt);
  updateCheckpoint(world, dt);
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
  ctx.strokeStyle = '#35404e';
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
    ctx.fillStyle = opensAfter ? '#987d53' : '#424e60';
    ctx.fillRect(x, y, w, 2);
    ctx.fillRect(x, y + 2, 1, h - 2);
  }
}

const guardConeColor = guard => guard.state === 'ALERT' ? '#ef444440' :
  guard.state === 'SUSPICIOUS' ? '#facc143b' : '#d4d4d419';

function drawGuard(guard, world) {
  const stunned = guard.stun > 0 || world.player.lunge?.guard === guard;
  const staggering = guard.koTimer > 0;
  const flashing = guard.hitFlashTimer > 0;
  const alert = guard.state === 'ALERT';
  const suspicious = guard.state === 'SUSPICIOUS';
  const color = stunned ? '#c084fc' : staggering ? '#fecaca' : alert ? '#ef4444' : suspicious ? '#fde047' : '#facc15';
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

  if (!stunned && !staggering && (alert || guard.suspicion > 0)) {
    ctx.save();
    ctx.translate(guard.x, guard.y - GUARD.radius - 11);
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#18181b';
    if (alert || suspicious) {
      ctx.strokeText(alert ? '!' : '?', 0, 0);
      ctx.fillStyle = color;
      ctx.fillText(alert ? '!' : '?', 0, 0);
    }
    if (!alert) {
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

const facingRingPath = new Path2D();
for (let i = 0; i < FACING_RING_SEGMENTS; i++) {
  const angle = TAU * i / FACING_RING_SEGMENTS;
  const radius = 1 - FACING_RING_THICKNESS / 2 + facingRingTip(i <= FACING_RING_SEGMENTS / 2 ? angle : angle - TAU);
  const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
  if (i === 0) facingRingPath.moveTo(x, y);
  else facingRingPath.lineTo(x, y);
}
facingRingPath.closePath();

function drawPlayerFacingRing(player) {
  if (player.lunge) return;
  const radius = facingRingRadius(player);
  const { outline, fill } = facingRingStyle(isLocked(player));
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);
  ctx.scale(radius, radius);
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = '#fff';
  ctx.globalAlpha = alpha * fill;
  ctx.fill(facingRingPath);
  ctx.strokeStyle = '#fff';
  ctx.globalAlpha = alpha * outline;
  ctx.lineWidth = FACING_RING_THICKNESS;
  ctx.stroke(facingRingPath);
  ctx.restore();
}

function drawPlayerAim(player) {
  const arc = AIM.coneMin + AIM.coneUnfocused * (1 - player.focus) + player.bloom;
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);
  wedge(0, 0, AIM.coneRange, 0, arc, isLocked(player) ? 'rgba(74, 222, 128, 0.22)' : 'rgba(56, 189, 248, 0.14)');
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

function drawMoveStick(stick) {
  if (stick.id === null) return;
  const r = INPUT.stickRadius;
  const sprinting = input.runHeld && stick.tilt > 0;
  ring(stick.x, stick.y, r, sprinting ? 'rgba(251, 191, 36, 0.92)' : 'rgba(56, 189, 248, 0.38)', sprinting ? 3 : 2);
  ring(
    stick.x + stick.dx * r * stick.magnitude,
    stick.y + stick.dy * r * stick.magnitude,
    18, null, 0,
    sprinting ? 'rgba(251, 146, 60, 0.78)' : 'rgba(56, 189, 248, 0.55)',
  );
}

function drawFlatWorld(options, aim) {
  const { width, height } = viewport;
  const { player, guards, walls, bounds, bodies, mission, ripples, bullets, targets, cqcCandidate, tutorial, juice } = world;
  const { origin, walls: obstacles, sight, contains, training, aiming } = options;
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
  ctx.fillStyle = '#2c333f';
  ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
  drawGrid(view, worldViewport);
  drawWallShadows(obstacles);
  ctx.restore();
  lightmap.draw(ctx, world.lights, obstacles, { sight, player }, view, viewport);

  ctx.save();
  ctx.clip(sight);
  drawEntityShadow(ctx, player, world.lights, obstacles, player.radius);
  for (const guard of visibleGuards) drawEntityShadow(ctx, guard, world.lights, obstacles, GUARD.radius);
  drawPlayerFacingRing(player);
  ctx.restore();

  // The ghost is a remembered position and remains visible after rounding cover.
  drawLkpGhost(ctx, juice.lkpGhost, player.radius, traceChevron, motion.matches);
  drawWalls(walls, origin, contains);
  drawDoors(ctx, world.doors);
  if (!tutorial || tutorial.extractionReady) drawMission(ctx, mission, motion.matches, contains);
  if (training) drawTutorialMarker(ctx, training);

  ctx.save();
  ctx.clip(sight);
  drawFloorJuice(ctx, juice, motion.matches, contains);
  drawSecurityCones(ctx, world, contains);
  for (const guard of visibleGuards) {
    if (guard.stun === 0 && !(guard.koTimer > 0) && player.lunge?.guard !== guard) {
      drawVisionCone(ctx, guard, obstacles, guardDetectionRange(guard, player),
        guardVisionHalfArc(world, guard, player), guardConeColor(guard));
    }
    if (canTakedown(guard) && player.lunge?.guard !== guard) {
      const active = guard === cqcCandidate;
      drawVisionCone(ctx, { ...guard, angle: guard.angle + Math.PI }, obstacles, CQC.reach, CQC.halfArc,
        active ? '#38bdf855' : '#38bdf818', active ? '#7dd3fcaa' : undefined);
    }
  }
  for (const wave of ripples) {
    if (!contains(wave)) continue;
    const pulse = isSoundPulse(wave);
    ctx.globalAlpha = (1 - wave.radius / wave.maxRadius) * (pulse ? 0.7 : 0.8);
    ctx.setLineDash(pulse ? [SOUND.pulseDash, SOUND.pulseGap] : []);
    ring(wave.x, wave.y, wave.radius, wave.color, pulse ? SOUND.pulseWidth : 2);
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
  if (aiming && !cqcCandidate && !player.lunge) drawPlayerAim(player);
  for (const body of bodies) if (contains(body)) drawBody(body);
  drawScenarioActors(ctx, world, contains);
  drawKeycards(ctx, world.keycards, contains);
  drawSecurityDevices(ctx, world, motion.matches, contains);
  drawTargets(ctx, targets, contains);
  drawLightFixtures(ctx, world, contains, motion.matches);
  for (const guard of visibleGuards) drawGuard(guard, world);
  const target = world.aimTarget;
  if (aiming && target && contains(target) && !target.disabled && !target.destroyed && !cqcCandidate && !player.lunge &&
      (guards.includes(target) || world.security.cameras.includes(target) || targets.includes(target) || target === world.vip)) {
    drawLockBrackets(target, 44 - player.focus * 24, isLocked(player));
  }
  for (const bullet of bullets) {
    if (!contains(bullet)) continue;
    const speed = Math.hypot(bullet.vx, bullet.vy) || 1;
    const trail = JUICE.tracerLength * (bullet.lethal ? 1 : 0.72);
    ctx.save();
    ctx.strokeStyle = '#fef08a';
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = bullet.lethal ? 1.6 : 1.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bullet.x - bullet.vx / speed * trail, bullet.y - bullet.vy / speed * trail);
    ctx.lineTo(bullet.x, bullet.y);
    ctx.stroke();
    ctx.restore();
    ring(bullet.x, bullet.y, bullet.lethal ? 2.2 : 1.6, null, 0, '#fff7d6');
  }
  drawImpactJuice(ctx, juice);
  if (!missionEnded(mission)) drawDistractions(ctx, world, aim, view, contains);
  ctx.restore();

  drawPlayer(player, recoil, motion.matches);
  drawPeekSightline(ctx, player, origin);
  ctx.restore();
}

let sightFrame;
function frameSight(player, walls, origin) {
  if (sightFrame?.x === player.x && sightFrame.y === player.y &&
      sightFrame.origin.x === origin.x && sightFrame.origin.y === origin.y &&
      sightFrame.walls.length === walls.length && sightFrame.walls.every((wall, i) => wall === walls[i])) {
    return sightFrame;
  }
  // Snapshot the obstacles so a door toggle or a wall removed mid-mission
  // invalidates the cached path, even if the player is standing still.
  const snapshot = [...walls];
  const { radial, peek, contains } = createVisibility(player, snapshot, origin);
  return sightFrame = {
    x: player.x, y: player.y, origin, walls: snapshot, sight: visibilityPath(radial, peek), contains,
  };
}

function render(now) {
  const { width, height } = viewport;
  if (!width || !height) return;
  const { player, camera, mission, tutorial } = world;
  const reducedMotion = motion.matches;
  const origin = { x: player.x + camera.peekX, y: player.y + camera.peekY };
  const walls = solidObstacles(world);
  const { sight, contains } = frameSight(player, walls, origin);
  const aiming = input.isAiming();
  const peeking = input.isPeeking() && !!world.peekCandidate;
  const training = tutorial && !missionEnded(mission) ? tutorialPrompt(world, input.usingTouch) : null;
  const perspective = renderer3D?.available;
  view = cameraView(camera, reducedMotion);
  if (perspective) view = renderer3D.prepareView(view, viewport);
  const aim = input.getAim(now);
  const options = { contains, origin, walls, sight, aiming, peeking, aim, training, reducedMotion, now };
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  sceneCanvas.hidden = !perspective;
  if (perspective) {
    renderer3D.draw(world, options, view, viewport);
    ctx.clearRect(0, 0, width, height);
  } else {
    drawFlatWorld(options, aim);
  }
  drawMissionBearing(ctx, world, view, viewport, hud.height(), contains);
  drawMoveStick(input.sticks.move);
  drawStick(input.sticks.aim, 'rgba(250, 204, 21, 0.5)', INPUT.aimStickRadius, input.outerRingFire && INPUT.outerTrigger, '#ef4444');
  hud.update(world, {
    aiming, peeking, moving: input.getMovement().tilt > 0,
    quickTap: input.quickTap, outerRingFire: input.outerRingFire, training,
    touch: input.usingTouch || coarse.matches,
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
  const paused = screen !== 'play' || rotationRequired || hud.overlayOpen;
  const dt = paused || last === null ? 0 : Math.min((now - last) / 1000, LOOP.maxFrame);
  last = now;
  accumulator += dt;
  while (accumulator >= LOOP.step) {
    tick(now, LOOP.step);
    accumulator -= LOOP.step;
  }
  syncAlarmAudio();
  if (screen === 'play' && !rotationRequired) render(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
