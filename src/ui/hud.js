import { SECURITY } from '../config.js';
import { isFootstepLoud } from '../systems/acoustics.js';
import { KEY_COLORS } from '../systems/doorSystem.js';
import { hasAlertSight } from '../systems/guardAwareness.js';
import { currentObjective, missionEnded, stealthRating, tacticalBreakdown } from '../systems/missionSystem.js';
import { canReload, contextualActions, isLocked } from '../systems/playerSystem.js';
import { facilityAlarmActive } from '../systems/securitySystem.js';

function badge(element, text, tone = '') {
  if (element.textContent !== text) element.textContent = text;
  if (element.dataset.tone !== tone) element.dataset.tone = tone;
}

function pressed(button, active) {
  const value = String(active);
  if (button.getAttribute('aria-pressed') === value) return false;
  button.setAttribute('aria-pressed', value);
  return true;
}

function formatElapsed(seconds) {
  const whole = Math.floor(seconds + 1e-9);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

const isTouchClick = event => event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;

function nearMetalDetector(world) {
  const player = world.player;
  if (!player) return false;
  const reach = (player.radius ?? 16) + 28;
  for (const det of world.metalDetectors ?? []) {
    if (!det || !Number.isFinite(det.x) || !Number.isFinite(det.y)) continue;
    const w = det.w ?? 0, h = det.h ?? 0;
    const cx = Math.min(det.x + w, Math.max(det.x, player.x));
    const cy = Math.min(det.y + h, Math.max(det.y, player.y));
    if ((player.x - cx) ** 2 + (player.y - cy) ** 2 <= reach * reach) return true;
  }
  return false;
}

function vipIsFleeing(vip) {
  const state = `${vip?.state ?? ''}`.toLowerCase();
  return state === 'flee' || state === 'fleeing';
}

function levelNumber(index) {
  return String(index).padStart(2, '0');
}

function levelTitle(codeName) {
  const title = `${codeName ?? ''}`.split('//')[1];
  return (title ?? codeName ?? '').trim();
}

function makeLevelTile(doc, option, index) {
  const tile = doc.createElement('button');
  const number = levelNumber(index);
  const title = levelTitle(option.codeName);
  tile.type = 'button';
  tile.className = 'lobby-level';
  tile.dataset.levelId = option.id;
  tile.setAttribute('role', 'listitem');
  if (!option.unlocked) {
    tile.disabled = true;
    tile.setAttribute('aria-label', `${number} locked`);
    const num = doc.createElement('span');
    num.className = 'lobby-level-number';
    num.textContent = number;
    const lock = doc.createElement('span');
    lock.className = 'lobby-lock';
    lock.setAttribute('aria-hidden', 'true');
    tile.append(num, lock);
    return tile;
  }
  tile.setAttribute('aria-label', `${number} ${title}`);
  const num = doc.createElement('span');
  num.className = 'lobby-level-number';
  num.textContent = number;
  const name = doc.createElement('span');
  name.className = 'lobby-level-title';
  name.textContent = title;
  tile.append(num, name);
  return tile;
}

function bindTap(button, activate) {
  const touches = new Set();
  let touchRelease = -Infinity;
  // Secondary touches may not produce a click while another finger holds the aim stick.
  button.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && !button.disabled) touches.add(event.pointerId);
  });
  const cancel = event => touches.delete(event.pointerId);
  button.addEventListener('pointercancel', cancel);
  button.addEventListener('lostpointercapture', cancel);
  button.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') return;
    touchRelease = event.timeStamp;
    if (!touches.delete(event.pointerId) || button.disabled) return;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    if (event.clientX >= left && event.clientX <= right &&
        event.clientY >= top && event.clientY <= bottom) activate(true);
  });
  button.addEventListener('click', event => {
    if (button.disabled) return;
    const touch = isTouchClick(event);
    if (event.detail > 0 && (touch || !event.pointerType) && event.timeStamp - touchRelease < 500) return;
    activate(touch);
  });
}

function bindInteract(button, activate) {
  const debounceMs = 250;
  let lastPress = -Infinity;
  const press = event => {
    if (button.disabled || event.timeStamp - lastPress < debounceMs) return;
    lastPress = event.timeStamp;
    activate();
  };
  button.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.button === 0) press(event);
  });
  button.addEventListener('touchstart', event => {
    // Suppress compatibility mouse events even if the finger stays down past the debounce.
    event.preventDefault();
    press(event);
  }, { passive: false });
  button.addEventListener('click', event => {
    if (button.disabled || (event.detail > 0 && (isTouchClick(event) ||
        event.timeStamp - lastPress < debounceMs))) return;
    activate();
  });
}

function bindHold(root, button, setHeld) {
  let pointer = null, key = null;
  const release = () => {
    const id = pointer;
    pointer = key = null;
    if (id !== null && button.hasPointerCapture(id)) button.releasePointerCapture(id);
    setHeld(false);
  };
  button.addEventListener('pointerdown', event => {
    if (button.disabled || event.button !== 0 || pointer !== null || key !== null) return;
    pointer = event.pointerId;
    button.setPointerCapture(pointer);
    setHeld(true);
  });
  const endPointer = event => { if (pointer === event.pointerId) release(); };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    root.addEventListener(type, endPointer, true);
    button.addEventListener(type, endPointer);
  }
  button.addEventListener('keydown', event => {
    if (button.disabled || !['Space', 'Enter'].includes(event.code)) return;
    event.preventDefault();
    if (event.repeat || key !== null || pointer !== null) return;
    key = event.code;
    setHeld(true);
  });
  button.addEventListener('keyup', event => {
    if (event.code !== key) return;
    event.preventDefault();
    release();
  });
  button.addEventListener('blur', () => { if (key !== null) release(); });
  root.defaultView?.addEventListener('blur', release);
  root.addEventListener('visibilitychange', () => { if (root.hidden) release(); });
  return release;
}

export function createHud(root = document, { audio } = {}) {
  const byId = id => root.querySelector(`#${id}`);
  const fps = byId('fps-display');
  let fpsSampleStart = null, fpsFrameCount = 0;
  const ammo = byId('ammo-display');
  const coins = byId('coin-display');
  const ammoCount = ammo.querySelector?.('.hud-count') ?? ammo;
  const coinCount = coins.querySelector?.('.hud-count') ?? coins;
  const cards = Object.keys(KEY_COLORS).map(color => [color, byId(`card-${color.toLowerCase()}`)]);
  const presence = byId('presence-status');
  const alert = byId('alert-status');
  const vignette = byId('alert-vignette');
  const countdown = byId('alarm-countdown');
  const focus = byId('focus-status');
  const actions = Object.fromEntries(['fire', 'peek', 'coin', 'reload', 'interact']
    .map(name => [name, { button: byId(`btn-${name}`), prompt: byId(`key-${name}`) }]));
  const run = byId('btn-run');
  const trigger = byId('btn-trigger');
  const outerRing = byId('btn-outer-ring');
  const autoLock = byId('btn-auto-lock');
  const suppressor = byId('btn-suppressor');
  const sfx = byId('btn-sfx');
  const menu = byId('menu-toggle');
  const pauseButton = byId('btn-pause');
  const header = byId('game-hud');
  const drawer = byId('controls-drawer');
  const pauseMenu = byId('pause-menu');
  const pauseResume = byId('btn-pause-resume');
  const exitLobby = byId('btn-exit-lobby');
  const debugTools = byId('debug-tools');
  const settingsClose = byId('btn-settings-close');
  const skipTraining = byId('btn-skip-training');
  const lobby = byId('lobby');
  const lobbyHome = byId('lobby-home');
  const lobbyPicker = byId('lobby-picker');
  const lobbyGrid = byId('lobby-level-grid');
  const lobbyBack = byId('btn-lobby-back');
  const loadGame = byId('btn-load-game');
  const select = byId('mission-select');
  const sandbox = byId('sandbox-unlock');
  const intro = byId('mission-intro');
  const guide = byId('tutorial-guide');
  const step = byId('tutorial-step');
  const instruction = byId('tutorial-instruction');
  const interactLabel = byId('interact-label');
  const secondaryPrompt = byId('key-interact-secondary');
  const secondaryLabel = byId('interact-secondary-label');
  const objective = byId('mission-status');
  const summary = byId('mission-summary');
  const debrief = byId('summary-debrief');
  const missionPicker = byId('summary-picker');
  const missionChoices = byId('summary-missions');
  const levelSelect = byId('btn-level-select');
  const next = byId('btn-next-mission');
  const title = byId('summary-title');
  const rating = byId('summary-rating');
  const shots = byId('summary-shots');
  const takedowns = byId('summary-takedowns');
  const time = byId('summary-time');
  const breakdown = byId('summary-breakdown-value');
  drawer.hidden = true;
  pauseMenu.hidden = true;
  lobbyPicker.hidden = true;
  lobbyHome.hidden = false;
  let releasePeek = () => {};
  let releaseRun = () => {};
  let levelManager;
  let debugMode = false;
  let playing = false;
  let onSettingsChange = () => {};
  let progressionApi = {};

  function overlayOpen() {
    return !drawer.hidden || !pauseMenu.hidden;
  }

  function notifyOverlay() {
    onSettingsChange(overlayOpen());
  }

  function showDrawer(open) {
    drawer.hidden = !open;
    menu.setAttribute('aria-expanded', String(open));
    root.documentElement?.classList.toggle('settings-open', open);
    notifyOverlay();
  }

  function showPause(open) {
    pauseMenu.hidden = !open;
    pauseButton.setAttribute('aria-expanded', String(open));
    root.documentElement?.classList.toggle('pause-open', open);
    if (open) {
      releasePeek();
      releaseRun();
      pauseResume.focus?.({ preventScroll: true });
    } else if (playing) {
      byId('game')?.focus?.({ preventScroll: true });
    }
    notifyOverlay();
  }

  function showLobbyPicker(open) {
    lobbyHome.hidden = open;
    lobbyPicker.hidden = !open;
    if (open) updateLevelPicker(levelManager);
  }

  function updateLevelPicker(levels) {
    if (!levels?.options || !lobbyGrid.replaceChildren) return;
    const doc = lobbyGrid.ownerDocument ?? root;
    const tiles = levels.options().map((option, index) => makeLevelTile(doc, option, index));
    lobbyGrid.replaceChildren(...tiles);
  }

  function showDebrief() {
    debrief.hidden = false;
    missionPicker.hidden = true;
    summary.setAttribute('aria-labelledby', 'summary-title');
    summary.setAttribute('aria-describedby', 'summary-reason');
  }

  if (audio) {
    const updateSfx = () => {
      pressed(sfx, !audio.muted);
      sfx.textContent = `SFX: ${audio.muted ? 'OFF' : 'ON'}`;
    };
    sfx.addEventListener('click', () => {
      audio.setMuted(!audio.muted);
      updateSfx();
    });
    updateSfx();
  }

  menu.addEventListener('click', () => showDrawer(drawer.hidden));
  settingsClose.addEventListener('click', () => showDrawer(false));
  pauseButton.addEventListener('click', () => {
    if (!playing || summary.open) return;
    showPause(pauseMenu.hidden);
  });
  pauseResume.addEventListener('click', () => showPause(false));
  summary.addEventListener('cancel', event => {
    event.preventDefault();
    if (missionPicker.hidden) return;
    showDebrief();
    levelSelect.focus({ preventScroll: true });
  });
  root.addEventListener('keydown', event => {
    if (event.code !== 'Escape') return;
    if (!drawer.hidden) {
      showDrawer(false);
      menu.focus?.();
      return;
    }
    if (!pauseMenu.hidden) {
      showPause(false);
      return;
    }
    if (!playing || summary.open || !lobby.hidden) return;
    event.preventDefault?.();
    showPause(true);
  });

  function updateSelector(levels) {
    levelManager = levels;
    const options = levels.options().map(({ id, codeName, unlocked, completed, bestRating }) => {
      const option = select.ownerDocument.createElement('option');
      option.value = id;
      option.disabled = !unlocked;
      const suffix = completed ? ` · ${bestRating ?? 'Complete'}` : !unlocked ? ' · Locked' : '';
      option.textContent = codeName + suffix;
      return option;
    });
    select.replaceChildren(...options);
    select.value = levels.current.id;
    sandbox.checked = levels.sandbox;
    loadGame.disabled = !levels.hasSave;
    if (!lobbyPicker.hidden) updateLevelPicker(levels);
  }

  function updateSummary(mission, levels) {
    if (!missionEnded(mission) || summary.open) return;
    intro.hidden = true;
      showDrawer(false);
      showPause(false);
      releasePeek();
      releaseRun();
    showDebrief();
    const complete = mission.phase === 'COMPLETE';
    byId('summary-mission').textContent = levels.current.codeName;
    summary.dataset.outcome = complete ? 'success' : 'failure';
    title.textContent = complete ? 'MISSION COMPLETE' : 'MISSION COMPROMISED';
    breakdown.textContent = tacticalBreakdown(mission);
    rating.textContent = stealthRating(mission.metrics);
    shots.textContent = String(mission.metrics.shotsFired);
    takedowns.textContent = String(mission.metrics.takedowns);
    time.textContent = `${formatElapsed(mission.elapsed)} / ${formatElapsed(levels.current.parTime)} par`;
    next.hidden = !levels.next;
    next.disabled = !complete;
    summary.showModal();
    summary.scrollTop = 0;
  }

  function actionState(name, available) {
    const { button, prompt } = actions[name];
    if (button.disabled === available) button.disabled = !available;
    const disabled = String(!available);
    if (prompt.getAttribute('aria-disabled') !== disabled) prompt.setAttribute('aria-disabled', disabled);
  }

  function updateKeycards(player) {
    for (const [color, element] of cards) {
      const hidden = !player.keycards?.has(color);
      if (element.hidden !== hidden) element.hidden = hidden;
    }
  }

  return {
    closeDrawer: () => { if (!drawer.hidden) showDrawer(false); },
    get settingsOpen() { return !drawer.hidden; },
    get pauseOpen() { return !pauseMenu.hidden; },
    get overlayOpen() { return overlayOpen(); },
    setDebug(enabled) {
      debugMode = !!enabled;
      debugTools.hidden = !debugMode;
      fps.hidden = !debugMode;
      menu.setAttribute('aria-label', debugMode ? 'Controls' : 'Settings');
      const icon = menu.querySelector?.('span');
      if (icon) icon.textContent = debugMode ? '☰' : '⚙';
      byId('controls-title').textContent = debugMode ? 'Controls' : 'Settings';
      root.documentElement?.classList.toggle('debug-mode', debugMode);
    },
    showLobby(levels) {
      if (summary.open) summary.close();
      playing = false;
      showPause(false);
      showDrawer(false);
      releasePeek();
      releaseRun();
      skipTraining.hidden = true;
      lobby.hidden = false;
      showLobbyPicker(false);
      root.documentElement?.classList.add('in-lobby');
      if (levels) updateSelector(levels);
    },
    showPlay() {
      playing = true;
      lobby.hidden = true;
      showLobbyPicker(false);
      root.documentElement?.classList.remove('in-lobby');
    },
    setSettingsListener(listener) { onSettingsChange = listener ?? (() => {}); },
    height: () => header.getBoundingClientRect().bottom,
    recordFrame(now) {
      if (fpsSampleStart === null) {
        fpsSampleStart = now;
        return;
      }
      fpsFrameCount++;
      const elapsed = now - fpsSampleStart;
      if (elapsed < 500) return;
      badge(fps, `${Math.round(fpsFrameCount * 1000 / elapsed)} FPS`);
      fpsSampleStart = now;
      fpsFrameCount = 0;
    },
    resetFrameRate() {
      fpsSampleStart = null;
      fpsFrameCount = 0;
      badge(fps, '— FPS');
    },
    updateSelector,
    showLevel(levels, focus) {
      if (summary.open) summary.close();
      playing = true;
      releasePeek();
      showPause(false);
      showDrawer(false);
      lobby.hidden = true;
      showLobbyPicker(false);
      root.documentElement?.classList.remove('in-lobby');
      updateSelector(levels);
      updateKeycards(levels.world.player);
      skipTraining.hidden = !levels.world.tutorial;
      if (focus) byId('game').focus({ preventScroll: true });
      intro.hidden = true;
      guide.hidden = true;
      byId('intro-code').textContent = levels.current.codeName;
      byId('intro-briefing').textContent = levels.current.briefing;
      // Recompute display before unhiding so a fast switch restarts the fade.
      void intro.offsetWidth;
      intro.hidden = !!levels.world.tutorial;
    },
    bind(enqueue, progression, setPeekHeld = () => {}, setRunHeld = () => {}) {
      progressionApi = progression ?? {};
      const stopPress = event => event.stopPropagation();
      for (const button of [...Object.values(actions).map(action => action.button), run, skipTraining, menu, pauseButton]) {
        button.addEventListener('pointerdown', stopPress);
        button.addEventListener('touchstart', stopPress, { passive: true });
      }
      releasePeek = bindHold(root, actions.peek.button, setPeekHeld);
      releaseRun = bindHold(root, run, held => {
        setRunHeld(held);
        pressed(run, held);
      });
      skipTraining.addEventListener('click', () => progression.skipTutorial?.());
      byId('btn-new-game').addEventListener('click', () => {
        progression.startNew?.({ skipTutorial: byId('skip-tutorial').checked });
      });
      loadGame.addEventListener('click', () => {
        if (loadGame.disabled || !levelManager?.hasSave) return;
        showLobbyPicker(true);
      });
      lobbyBack.addEventListener('click', () => showLobbyPicker(false));
      lobbyGrid.addEventListener('click', event => {
        const tile = event.target.closest?.('.lobby-level');
        if (!tile || tile.disabled) return;
        progressionApi.select?.(tile.dataset.levelId);
      });
      exitLobby.addEventListener('click', () => {
        showPause(false);
        progressionApi.lobby?.();
      });
      byId('btn-lobby-settings').addEventListener('click', () => showDrawer(true));
      select.addEventListener('change', () => progression.select(select.value));
      sandbox.addEventListener('change', () => progression.sandbox(sandbox.checked));
      next.addEventListener('click', progression.next);
      byId('btn-play-again').addEventListener('click', progression.replay);
      levelSelect.addEventListener('click', () => {
        if (summary.open) summary.close();
        progression.lobby?.();
      });
      byId('btn-summary-back').addEventListener('click', () => {
        showDebrief();
        levelSelect.focus();
      });
      bindTap(actions.reload.button, () => enqueue('reload'));
      bindInteract(actions.interact.button, () => enqueue('interact'));
      for (const [button, action] of [
        [outerRing, 'outerRingMode'],
        [trigger, 'triggerMode'], [autoLock, 'autoLock'], [suppressor, 'suppressor'], [byId('btn-reset'), 'reset'],
      ]) {
        button.addEventListener('click', () => {
          if (action === 'reset') showDrawer(false);
          enqueue(action);
        });
      }
      bindTap(actions.fire.button, touch => enqueue('fire', { usePointer: !touch }));
      bindTap(actions.coin.button, touch => enqueue('throwCoin', { usePointer: !touch }));
    },
    update(world, { aiming, peeking, moving, quickTap, outerRingFire, training, touch }, levels) {
      const { player, guards, mission, security } = world;
      if (mission.elapsed >= 3 - 1e-9) intro.hidden = true;
      const locked = isLocked(player);
      const exposed = guards.some(hasAlertSight);
      const alerted = guards.some(guard => guard.state === 'ALERT');
      const suspicious = guards.some(guard => guard.state === 'SUSPICIOUS');
      const loud = isFootstepLoud(player);
      const alarm = facilityAlarmActive(world);
      const threat = alarm ? 'ALARM' : exposed || alerted ? 'ALERT' : suspicious ? 'SUSPICIOUS' : 'CALM';
      if (vignette.dataset.level !== threat) vignette.dataset.level = threat;
      countdown.hidden = !alarm;
      if (alarm) badge(countdown, `ALARM ${Math.ceil(security?.alarmTimer ?? 0)}`);
      const playing = !missionEnded(mission);
      root.documentElement?.classList.toggle('using-touch', !!touch);
      const showGuide = !!training && playing;
      if (guide.hidden === showGuide) guide.hidden = !showGuide;
      if (showGuide) {
        badge(step, training.title);
        badge(instruction, training.text);
      }
      const candidates = contextualActions(world, moving);
      const primary = candidates.next().value;
      const secondary = candidates.next().value;

      badge(ammoCount, `${player.ammo}/${player.reserve}`);
      if (ammo.dataset.tone !== (player.ammo <= 2 ? 'danger' : '')) ammo.dataset.tone = player.ammo <= 2 ? 'danger' : '';
      badge(coinCount, String(player.coins));
      if (coins.dataset.tone !== (player.coins === 0 ? 'warn' : '')) coins.dataset.tone = player.coins === 0 ? 'warn' : '';
      updateKeycards(player);
      const noise = loud ? 'loud' : 'silent';
      const concealment = player.isInShadow ? 'hidden' : 'lit';
      if (presence.dataset.noise !== noise) presence.dataset.noise = noise;
      if (presence.dataset.concealment !== concealment) presence.dataset.concealment = concealment;
      const presenceLabel = `${loud ? 'Loud' : 'Silent'} and ${player.isInShadow ? 'hidden' : 'lit'}`;
      if (presence.getAttribute('aria-label') !== presenceLabel) presence.setAttribute('aria-label', presenceLabel);
      skipTraining.hidden = !world.tutorial || !playing;
      alert.hidden = !(alarm || exposed || alerted || suspicious);
      badge(alert, alarm ? 'FACILITY ALARM' : exposed ? 'SPOTTED' : alerted ? 'PURSUIT' : 'SUSPICIOUS',
        alarm || exposed || alerted ? 'danger' : 'warn');
      if (mission.phase === 'COMPLETE') badge(objective, 'Mission complete', 'safe');
      else if (mission.phase === 'COMPROMISED') badge(objective, 'Mission compromised', 'danger');
      else if (exposed) badge(objective, 'Break line of sight!', 'danger');
      else if (player.armed !== false && nearMetalDetector(world)) badge(objective, 'Drop weapon', 'warn');
      else if (vipIsFleeing(world.vip)) badge(objective, 'VIP fleeing', 'danger');
      else if (primary?.label === 'LOCKED' || secondary?.label === 'LOCKED') {
        badge(objective, (primary?.label === 'LOCKED' ? primary : secondary).description, 'warn');
      }
      else if (primary?.label === 'UNLOCK' || (!touch && secondary?.label === 'UNLOCK')) {
        badge(objective, touch ? 'Keycard ready · UNLOCK' : `UNLOCK [${primary?.label === 'UNLOCK' ? 'F' : 'C'}]`, 'safe');
      }
      else if (mission.phase === 'EXTRACT' && (world.hostages ?? []).some(hostage => hostage?.following)) {
        badge(objective, 'Escort to extraction', 'safe');
      }
      else if (player.armed === false && mission.phase === 'EXTRACT' &&
          (mission.requireUnarmedExtract || world.requireUnarmedExtract)) {
        badge(objective, 'Unarmed', 'warn');
      }
      else if (training) badge(objective, 'Field Training');
      else if (mission.phase === 'EXTRACT') badge(objective, 'Objectives secured · Reach green extraction', 'safe');
      else {
        const target = currentObjective(world);
        const count = mission.objectives.length > 1 ? `${mission.completed.size}/${mission.objectives.length} · ` : '';
        badge(objective, target ? `${count}${target.label}` : 'Find the next objective',
          target?.type === 'SABOTAGE' ? 'warn' : '');
      }
      focus.hidden = !aiming;
      badge(focus, locked ? 'LOCKED' : `AIM ${Math.round(player.focus * 100)}%`, locked ? 'safe' : 'warn');
      const fireReady = locked && player.ammo > 0;
      actions.fire.button.classList.toggle('ready', fireReady);
      actions.fire.prompt.classList.toggle('ready', fireReady);
      if (pressed(actions.peek.button, !!peeking)) actions.peek.prompt.dataset.active = String(!!peeking);
      const free = playing && !player.lunge;
      actionState('fire', free && (player.fireCooldown <= 0 || !!player.draggedBody));
      actionState('peek', free && (!!world.peekCandidate || !!player.draggedBody));
      actionState('coin', free && player.coins > 0);
      actionState('reload', free && canReload(world));
      const { button } = actions.interact;
      actionState('interact', !!primary);
      badge(button, primary?.label ?? 'ACT');
      badge(interactLabel, primary?.description ?? primary?.label ?? 'ACT');
      const accessibleLabel = primary?.description ?? primary?.label ?? 'Interact';
      if (button.getAttribute('aria-label') !== accessibleLabel) button.setAttribute('aria-label', accessibleLabel);
      if (secondaryPrompt.hidden === !!secondary) secondaryPrompt.hidden = !secondary;
      if (secondary) badge(secondaryLabel, secondary.description ?? secondary.label);
      const sabotage = security?.sabotage;
      const progress = primary?.kind === 'panel' && sabotage?.panel === primary.target
        ? sabotage.elapsed / SECURITY.panel.sabotageTime
        : primary?.kind === 'objective' ? primary.target.progress / primary.target.holdTime : 0;
      const percent = `${Math.floor(progress * 100)}%`;
      if (button.style.getPropertyValue('--progress') !== percent) button.style.setProperty('--progress', percent);

      for (const [button, label, active, key] of [
        [trigger, 'Quick-Tap', quickTap, 'M'], [suppressor, 'Suppressor', player.suppressed, 'Q'],
        [outerRing, 'Outer-Ring Fire', outerRingFire],
        [autoLock, 'Auto-Lock', player.autoLockEnabled],
      ]) {
        if (pressed(button, active)) button.textContent = `${label}: ${active ? 'ON' : 'OFF'}${key ? ` (${key})` : ''}`;
      }
      updateSummary(mission, levels);
    },
  };
}
