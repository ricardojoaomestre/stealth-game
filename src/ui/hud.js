import { MOVEMENT, SECURITY } from '../config.js';
import { hasAlertSight } from '../systems/guardAwareness.js';
import { currentObjective, missionEnded, stealthRating } from '../systems/missionSystem.js';
import { isLocked } from '../systems/playerSystem.js';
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

function bindTap(button, activate) {
  let touchRelease = -Infinity;
  // Secondary touches may not produce a click while another finger holds the aim stick.
  button.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') return;
    touchRelease = event.timeStamp;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    if (!button.disabled && event.clientX >= left && event.clientX <= right &&
        event.clientY >= top && event.clientY <= bottom) activate(true);
  });
  button.addEventListener('click', event => {
    const touch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;
    if (event.detail > 0 && (touch || !event.pointerType) && event.timeStamp - touchRelease < 500) return;
    activate(touch);
  });
}

export function createHud(root = document) {
  const byId = id => root.querySelector(`#${id}`);
  const ammo = byId('ammo-display');
  const coins = byId('coin-display');
  const stealth = byId('stealth-status');
  const alarm = byId('alarm-status');
  const focus = byId('focus-status');
  const fire = byId('btn-fire');
  const peek = byId('btn-peek');
  const crouch = byId('btn-crouch');
  const coin = byId('btn-coin');
  const takedown = byId('btn-takedown');
  const sabotage = byId('btn-sabotage');
  const trigger = byId('btn-trigger');
  const outerRing = byId('btn-outer-ring');
  const autoLock = byId('btn-auto-lock');
  const suppressor = byId('btn-suppressor');
  const menu = byId('menu-toggle');
  const header = byId('game-hud');
  const drawer = byId('controls-drawer');
  const select = byId('mission-select');
  const sandbox = byId('sandbox-unlock');
  const intro = byId('mission-intro');
  const objective = byId('mission-status');
  const summary = byId('mission-summary');
  const next = byId('btn-next-mission');
  const title = byId('summary-title');
  const rating = byId('summary-rating');
  const shots = byId('summary-shots');
  const takedowns = byId('summary-takedowns');
  const time = byId('summary-time');
  const alarms = byId('summary-alarms');
  let choosingAfterMission = false;

  function showDrawer(open) {
    if (!open) choosingAfterMission = false;
    drawer.hidden = !open;
    menu.setAttribute('aria-expanded', String(open));
  }

  menu.addEventListener('click', () => showDrawer(drawer.hidden));
  summary.addEventListener('cancel', event => event.preventDefault());
  root.addEventListener('keydown', event => {
    if (event.code !== 'Escape' || drawer.hidden) return;
    showDrawer(false);
    menu.focus();
  });

  function updateSelector(levels) {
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
    if (!missionEnded(mission) || summary.open || choosingAfterMission) return;
    intro.hidden = true;
    showDrawer(false);
    byId('summary-mission').textContent = levels.current.codeName;
    title.textContent = mission.phase === 'COMPLETE' ? 'Mission complete' : 'Mission compromised';
    rating.textContent = stealthRating(mission.metrics);
    shots.textContent = String(mission.metrics.shotsFired);
    takedowns.textContent = String(mission.metrics.takedowns);
    alarms.textContent = String(mission.metrics.alarms);
    time.textContent = `${formatElapsed(mission.elapsed)} / ${formatElapsed(levels.current.parTime)} par`;
    next.hidden = !levels.next;
    next.disabled = mission.phase !== 'COMPLETE';
    summary.showModal();
  }

  return {
    closeDrawer: () => { if (!drawer.hidden) showDrawer(false); },
    height: () => header.getBoundingClientRect().bottom,
    updateSelector,
    showLevel(levels, focus) {
      if (summary.open) summary.close();
      showDrawer(false);
      updateSelector(levels);
      if (focus) byId('game').focus({ preventScroll: true });
      intro.hidden = true;
      byId('intro-code').textContent = levels.current.codeName;
      byId('intro-briefing').textContent = levels.current.briefing;
      // Recompute display before unhiding so a fast switch restarts the fade.
      void intro.offsetWidth;
      intro.hidden = false;
    },
    bind(enqueue, progression) {
      select.addEventListener('change', () => progression.select(select.value));
      sandbox.addEventListener('change', () => progression.sandbox(sandbox.checked));
      next.addEventListener('click', progression.next);
      byId('btn-play-again').addEventListener('click', progression.replay);
      byId('btn-level-select').addEventListener('click', () => {
        choosingAfterMission = true;
        summary.close();
        showDrawer(true);
        drawer.scrollTop = 0;
        select.focus({ preventScroll: true });
      });
      for (const [button, action] of [
        [peek, 'peek'], [crouch, 'crouch'], [takedown, 'takedown'], [byId('btn-reload'), 'reload'],
      ]) {
        bindTap(button, () => enqueue(action));
      }
      for (const [button, action] of [
        [outerRing, 'outerRingMode'],
        [trigger, 'triggerMode'], [autoLock, 'autoLock'], [suppressor, 'suppressor'], [byId('btn-reset'), 'reset'],
      ]) {
        button.addEventListener('click', () => enqueue(action));
      }
      // Start on press, including a secondary touch. A keyboard click has no pointer press.
      sabotage.addEventListener('pointerdown', event => { if (event.button === 0) enqueue('sabotage'); });
      sabotage.addEventListener('click', event => { if (event.detail === 0) enqueue('sabotage'); });
      bindTap(fire, touch => enqueue('fire', { usePointer: !touch }));
      bindTap(coin, () => enqueue('throwCoin', { usePointer: false }));
    },
    update(world, { aiming, peeking, quickTap, outerRingFire }, levels) {
      const { player, guards, cqcCandidate, mission, security } = world;
      if (mission.elapsed >= 3 - 1e-9) intro.hidden = true;
      const locked = isLocked(player);
      const exposed = guards.some(hasAlertSight);
      const alerted = guards.some(guard => guard.state === 'ALERT');
      const suspicious = guards.some(guard => guard.state === 'SUSPICIOUS');
      const loud = player.speed > MOVEMENT.silentWalkCap;

      badge(ammo, `AMMO ${player.ammo}/${player.reserve}`, player.ammo <= 2 ? 'danger' : '');
      badge(coins, `COIN: ${player.coins}`, player.coins === 0 ? 'warn' : '');
      badge(stealth, exposed ? 'SPOTTED' : alerted ? 'PURSUIT' : suspicious ? 'SUSPICIOUS' :
        loud ? 'LOUD' : player.crouched ? 'CROUCHED' : 'SILENT',
        exposed || alerted ? 'danger' : suspicious || loud ? 'warn' : 'safe');
      alarm.hidden = !facilityAlarmActive(world);
      if (mission.phase === 'COMPLETE') badge(objective, 'Mission complete', 'safe');
      else if (mission.phase === 'COMPROMISED') badge(objective, 'Mission compromised', 'danger');
      else if (exposed) badge(objective, 'Break line of sight!', 'danger');
      else if (mission.phase === 'EXTRACT') badge(objective, 'Objectives secured · Reach green extraction', 'safe');
      else {
        const target = currentObjective(world);
        const count = mission.objectives.length > 1 ? `${mission.completed.size}/${mission.objectives.length} · ` : '';
        badge(objective, target ? `${count}${target.label} · Hold still` : 'Find the next objective',
          target?.type === 'SABOTAGE' ? 'warn' : '');
      }
      badge(focus, locked ? 'LOCKED' : aiming ? `AIM ${Math.round(player.focus * 100)}%` : 'AIM',
        locked ? 'safe' : aiming ? 'warn' : '');
      fire.classList.toggle('ready', locked);
      pressed(peek, peeking);
      pressed(crouch, player.crouched);
      coin.disabled = player.coins === 0 || !!player.lunge;
      takedown.hidden = missionEnded(mission) || !cqcCandidate;
      sabotage.hidden = missionEnded(mission) || !(security?.sabotage || sabotageCandidate(world));
      const progress = security?.sabotage ? Math.floor(security.sabotage.elapsed / SECURITY.panel.sabotageTime * 100) : 0;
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
