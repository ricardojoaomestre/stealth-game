import { SECURITY } from '../config.js';
import { isFootstepLoud } from '../systems/acoustics.js';
import { doorAction, doorCandidate, KEY_COLORS } from '../systems/doorSystem.js';
import { hasAlertSight } from '../systems/guardAwareness.js';
import { currentObjective, missionEnded, objectiveInReach, stealthRating } from '../systems/missionSystem.js';
import { canReload, environmentalAction, isLocked } from '../systems/playerSystem.js';
import { facilityAlarmActive, sabotageCandidate } from '../systems/securitySystem.js';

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

function bindOpen(button, activate) {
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
  const cards = Object.keys(KEY_COLORS).map(color => [color, byId(`card-${color.toLowerCase()}`)]);
  const stealth = byId('stealth-status');
  const lightStatus = byId('light-status');
  const alert = byId('alert-status');
  const focus = byId('focus-status');
  const actions = Object.fromEntries(['fire', 'peek', 'coin', 'reload', 'takedown', 'sabotage', 'hack', 'open', 'environment']
    .map(name => [name, { button: byId(`btn-${name}`), prompt: byId(`key-${name}`) }]));
  const trigger = byId('btn-trigger');
  const outerRing = byId('btn-outer-ring');
  const autoLock = byId('btn-auto-lock');
  const suppressor = byId('btn-suppressor');
  const sfx = byId('btn-sfx');
  const menu = byId('menu-toggle');
  const header = byId('game-hud');
  const drawer = byId('controls-drawer');
  const select = byId('mission-select');
  const sandbox = byId('sandbox-unlock');
  const intro = byId('mission-intro');
  const guide = byId('tutorial-guide');
  const step = byId('tutorial-step');
  const instruction = byId('tutorial-instruction');
  const openKey = byId('open-key');
  const openLabel = byId('open-label');
  const environmentLabel = byId('environment-label');
  const sabotageLabel = byId('sabotage-label');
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
  const reason = byId('summary-reason');
  let releasePeek = () => {};
  let levelManager;

  function showDrawer(open) {
    drawer.hidden = !open;
    menu.setAttribute('aria-expanded', String(open));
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
  summary.addEventListener('cancel', event => {
    event.preventDefault();
    if (missionPicker.hidden) return;
    showDebrief();
    levelSelect.focus({ preventScroll: true });
  });
  root.addEventListener('keydown', event => {
    if (event.code !== 'Escape' || drawer.hidden) return;
    showDrawer(false);
    menu.focus();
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
  }

  function updateSummary(mission, levels) {
    if (!missionEnded(mission) || summary.open) return;
    intro.hidden = true;
    showDrawer(false);
    releasePeek();
    showDebrief();
    const complete = mission.phase === 'COMPLETE';
    byId('summary-mission').textContent = levels.current.codeName;
    summary.dataset.outcome = complete ? 'success' : 'failure';
    title.textContent = complete ? 'MISSION COMPLETE' : 'MISSION COMPROMISED';
    reason.textContent = complete ? 'Extraction confirmed' : mission.failureReason ?? 'Mission failed';
    rating.textContent = stealthRating(mission.metrics);
    shots.textContent = String(mission.metrics.shotsFired);
    takedowns.textContent = String(mission.metrics.takedowns);
    time.textContent = `${formatElapsed(mission.elapsed)} / ${formatElapsed(levels.current.parTime)} par`;
    next.hidden = !levels.next;
    next.disabled = !complete;
    summary.showModal();
    summary.scrollTop = 0;
  }

  function actionState(name, available, contextual = false, keyboardAvailable = available) {
    const { button, prompt } = actions[name];
    if (button.disabled === available) button.disabled = !available;
    if (contextual) {
      if (button.hidden === available) button.hidden = !available;
      if (prompt.hidden === keyboardAvailable) prompt.hidden = !keyboardAvailable;
    }
    const disabled = String(!keyboardAvailable);
    if (prompt.getAttribute('aria-disabled') !== disabled) prompt.setAttribute('aria-disabled', disabled);
  }

  return {
    closeDrawer: () => { if (!drawer.hidden) showDrawer(false); },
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
      releasePeek();
      showDrawer(false);
      updateSelector(levels);
      if (focus) byId('game').focus({ preventScroll: true });
      intro.hidden = true;
      guide.hidden = true;
      byId('intro-code').textContent = levels.current.codeName;
      byId('intro-briefing').textContent = levels.current.briefing;
      // Recompute display before unhiding so a fast switch restarts the fade.
      void intro.offsetWidth;
      intro.hidden = !!levels.world.tutorial;
    },
    bind(enqueue, progression, setPeekHeld = () => {}) {
      const stopPress = event => event.stopPropagation();
      for (const { button } of Object.values(actions)) {
        button.addEventListener('pointerdown', stopPress);
        button.addEventListener('touchstart', stopPress, { passive: true });
      }
      releasePeek = bindHold(root, actions.peek.button, setPeekHeld);
      select.addEventListener('change', () => progression.select(select.value));
      sandbox.addEventListener('change', () => progression.sandbox(sandbox.checked));
      next.addEventListener('click', progression.next);
      byId('btn-play-again').addEventListener('click', progression.replay);
      levelSelect.addEventListener('click', () => {
        const choices = levelManager.options().map(({ id, codeName, unlocked, bestRating }) => {
          const button = root.createElement('button');
          button.type = 'button';
          button.className = 'pill';
          button.disabled = !unlocked;
          button.textContent = codeName + (!unlocked ? ' · Locked' : bestRating ? ` · ${bestRating}` : '');
          button.addEventListener('click', () => progression.select(id));
          return button;
        });
        missionChoices.replaceChildren(...choices);
        debrief.hidden = true;
        missionPicker.hidden = false;
        summary.setAttribute('aria-labelledby', 'summary-picker-title');
        summary.removeAttribute('aria-describedby');
        summary.scrollTop = 0;
        choices.find(button => !button.disabled)?.focus({ preventScroll: true });
      });
      byId('btn-summary-back').addEventListener('click', () => {
        showDebrief();
        levelSelect.focus();
      });
      for (const action of ['takedown', 'reload', 'hack']) {
        bindTap(actions[action].button, () => enqueue(action));
      }
      bindOpen(actions.open.button, () => enqueue('open'));
      for (const [button, action] of [
        [outerRing, 'outerRingMode'],
        [trigger, 'triggerMode'], [autoLock, 'autoLock'], [suppressor, 'suppressor'], [byId('btn-reset'), 'reset'],
      ]) {
        button.addEventListener('click', () => enqueue(action));
      }
      // Start on press, including a secondary touch. A keyboard click has no pointer press.
      const { button: sabotage } = actions.sabotage;
      sabotage.addEventListener('pointerdown', event => { if (!sabotage.disabled && event.button === 0) enqueue('sabotage'); });
      sabotage.addEventListener('click', event => { if (!sabotage.disabled && event.detail === 0) enqueue('sabotage'); });
      bindTap(actions.fire.button, touch => enqueue('fire', { usePointer: !touch }));
      bindTap(actions.coin.button, touch => enqueue('throwCoin', { usePointer: !touch }));
      bindTap(actions.environment.button, () => {
        const action = actions.environment.button.dataset.action;
        if (action) enqueue(action);
      });
    },
    update(world, { aiming, peeking, moving, quickTap, outerRingFire, training, touch }, levels) {
      const { player, guards, cqcCandidate, mission, security } = world;
      if (mission.elapsed >= 3 - 1e-9) intro.hidden = true;
      const locked = isLocked(player);
      const exposed = guards.some(hasAlertSight);
      const alerted = guards.some(guard => guard.state === 'ALERT');
      const suspicious = guards.some(guard => guard.state === 'SUSPICIOUS');
      const loud = isFootstepLoud(player);
      const alarm = facilityAlarmActive(world);
      const playing = !missionEnded(mission);
      root.documentElement?.classList.toggle('using-touch', !!touch);
      const showGuide = !!training && playing;
      if (guide.hidden === showGuide) guide.hidden = !showGuide;
      if (showGuide) {
        badge(step, training.title);
        badge(instruction, training.text);
      }
      const door = playing && doorCandidate(world);
      const doorVerb = door && doorAction(world, door);
      const lockedLabel = door && (door.keyColor ? `LOCKED (${door.keyColor} KEY)` : 'LOCKED · ACCESS REQUIRED');
      const doorLabel = doorVerb === 'LOCKED' ? lockedLabel : doorVerb;
      const environment = playing && environmentalAction(world);

      badge(ammo, `AMMO ${player.ammo}/${player.reserve}`, player.ammo <= 2 ? 'danger' : '');
      badge(coins, `COIN ${player.coins}`, player.coins === 0 ? 'warn' : '');
      for (const [color, element] of cards) element.hidden = !player.keycards?.has(color);
      badge(stealth, loud ? 'LOUD' : 'SILENT', loud ? 'warn' : 'safe');
      badge(lightStatus, player.isInShadow ? 'HIDDEN' : 'LIT', player.isInShadow ? 'safe' : 'warn');
      alert.hidden = !(alarm || exposed || alerted || suspicious);
      badge(alert, alarm ? 'FACILITY ALARM' : exposed ? 'SPOTTED' : alerted ? 'PURSUIT' : 'SUSPICIOUS',
        alarm || exposed || alerted ? 'danger' : 'warn');
      if (mission.phase === 'COMPLETE') badge(objective, 'Mission complete', 'safe');
      else if (mission.phase === 'COMPROMISED') badge(objective, 'Mission compromised', 'danger');
      else if (exposed) badge(objective, 'Break line of sight!', 'danger');
      else if (doorVerb === 'LOCKED') badge(objective, lockedLabel, 'warn');
      else if (doorVerb === 'UNLOCK') badge(objective, touch ? 'Keycard ready · UNLOCK' : `UNLOCK [${environment ? 'C' : 'F'}]`, 'safe');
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
      actionState('takedown', free && !!cqcCandidate, true);
      const sabotage = actions.sabotage.button;
      const panel = free && sabotageCandidate(world);
      const cameraControl = !!panel?.linkedCameraId;
      actionState('sabotage', !!panel, true, !!panel && !environment);
      badge(sabotage, cameraControl ? 'DISABLE CAM' : 'SABOTAGE');
      badge(sabotageLabel, cameraControl ? 'Disable camera' : 'Sabotage');
      const panelLabel = cameraControl ? 'Disable security camera' : 'Sabotage alarm panel';
      if (sabotage.getAttribute('aria-label') !== panelLabel) sabotage.setAttribute('aria-label', panelLabel);
      const inReach = free && !moving && objectiveInReach(world);
      actionState('hack', inReach?.type === 'SABOTAGE', true);
      // A locked door can be tried for feedback; the simulation still refuses to open it.
      actionState('open', !!door || inReach?.type === 'INTEL', true);
      badge(actions.open.button, doorLabel || 'OPEN');
      badge(openLabel, doorLabel || 'OPEN');
      badge(openKey, door && !environment ? 'F' : 'C');
      actionState('environment', !!environment, true);
      if (environment) {
        const { kind } = environment;
        const label = kind === 'DRAG' || kind === 'DROP' ? `${kind} BODY` : kind;
        const action = kind === 'DRAG' ? 'dragBody' : kind === 'DROP' ? 'dropBody' : 'lightSwitch';
        const { button } = actions.environment;
        badge(button, kind);
        badge(environmentLabel, label);
        if (button.dataset.action !== action) {
          button.dataset.action = action;
          button.setAttribute('aria-label', label);
        }
      }
      const progress = panel && security?.sabotage?.panel === panel
        ? Math.floor(security.sabotage.elapsed / SECURITY.panel.sabotageTime * 100) : 0;
      const percent = `${progress}%`;
      if (sabotage.style.getPropertyValue('--progress') !== percent) sabotage.style.setProperty('--progress', percent);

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
