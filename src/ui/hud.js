import { MOVEMENT, SECURITY } from '../config.js';
import { hasAlertSight } from '../systems/guardAwareness.js';
import { missionEnded, stealthRating } from '../systems/missionSystem.js';
import { isLocked } from '../systems/playerSystem.js';
import { facilityAlarmActive, sabotageCandidate } from '../systems/securitySystem.js';

function badge(element, text, tone = '') {
  if (element.textContent !== text) element.textContent = text;
  if (element.dataset.tone !== tone) element.dataset.tone = tone;
}

function formatElapsed(seconds) {
  const whole = Math.floor(seconds + 1e-9);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function createHud(root = document) {
  const byId = id => root.querySelector(`#${id}`);
  const ammo = byId('ammo-display');
  const coins = byId('coin-display');
  const stealth = byId('stealth-status');
  const alarm = byId('alarm-status');
  const focus = byId('focus-status');
  const fire = byId('btn-fire');
  const coin = byId('btn-coin');
  const takedown = byId('btn-takedown');
  const sabotage = byId('btn-sabotage');
  const trigger = byId('btn-trigger');
  const suppressor = byId('btn-suppressor');
  const menu = byId('menu-toggle');
  const drawer = byId('controls-drawer');
  const objective = byId('mission-status');
  const summary = byId('mission-summary');
  const title = byId('summary-title');
  const rating = byId('summary-rating');
  const shots = byId('summary-shots');
  const takedowns = byId('summary-takedowns');
  const time = byId('summary-time');

  function showDrawer(open) {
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

  function updateSummary(mission) {
    if (!missionEnded(mission)) {
      if (summary.open) {
        summary.close();
        byId('game').focus({ preventScroll: true });
      }
      return;
    }
    if (summary.open) return;
    showDrawer(false);
    title.textContent = mission.phase === 'COMPLETE' ? 'Mission complete' : 'Mission compromised';
    rating.textContent = stealthRating(mission.metrics);
    shots.textContent = String(mission.metrics.shotsFired);
    takedowns.textContent = String(mission.metrics.takedowns);
    time.textContent = formatElapsed(mission.elapsed);
    summary.showModal();
  }

  return {
    closeDrawer: () => { if (!drawer.hidden) showDrawer(false); },
    bind(enqueue) {
      for (const [button, action] of [
        [takedown, 'takedown'], [fire, 'fire'], [byId('btn-reload'), 'reload'],
        [trigger, 'triggerMode'], [suppressor, 'suppressor'], [byId('btn-reset'), 'reset'], [byId('btn-play-again'), 'reset'],
      ]) {
        button.addEventListener('click', () => enqueue(action));
      }
      // Start on press, including a secondary touch. A keyboard click has no pointer press.
      sabotage.addEventListener('pointerdown', event => { if (event.button === 0) enqueue('sabotage'); });
      sabotage.addEventListener('click', event => { if (event.detail === 0) enqueue('sabotage'); });
      const toss = () => enqueue('throwCoin', { usePointer: false });
      let touchRelease = -Infinity;
      // Secondary touches may not produce a click while another finger holds the aim stick.
      coin.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch') return;
        touchRelease = event.timeStamp;
        const { left, right, top, bottom } = coin.getBoundingClientRect();
        if (!coin.disabled && event.clientX >= left && event.clientX <= right &&
            event.clientY >= top && event.clientY <= bottom) toss();
      });
      coin.addEventListener('click', event => {
        if (event.pointerType === 'touch' ||
            (!event.pointerType && event.detail > 0 && event.timeStamp - touchRelease < 500)) return;
        toss();
      });
    },
    update(world, { aiming, quickTap }) {
      const { player, guards, cqcCandidate, mission, security } = world;
      const locked = isLocked(player);
      const exposed = guards.some(hasAlertSight);
      const alerted = guards.some(guard => guard.state === 'ALERT');
      const suspicious = guards.some(guard => guard.state === 'SUSPICIOUS');
      const loud = player.speed > MOVEMENT.silentWalkCap;

      badge(ammo, `AMMO ${player.ammo}/${player.reserve}`, player.ammo <= 2 ? 'danger' : '');
      badge(coins, `COIN: ${player.coins}`, player.coins === 0 ? 'warn' : '');
      badge(stealth, exposed ? 'SPOTTED' : alerted ? 'PURSUIT' : suspicious ? 'SUSPICIOUS' : loud ? 'LOUD' : 'SILENT',
        exposed || alerted ? 'danger' : suspicious || loud ? 'warn' : 'safe');
      alarm.hidden = !facilityAlarmActive(world);
      if (exposed) badge(objective, 'Break line of sight!', 'danger');
      else if (mission.phase === 'EXTRACT') badge(objective, 'Intel secured · Reach green extraction', 'safe');
      else badge(objective, 'Find intel · Hold still inside the blue ring');
      badge(focus, locked ? 'LOCKED' : aiming ? `AIM ${Math.round(player.focus * 100)}%` : 'AIM',
        locked ? 'safe' : aiming ? 'warn' : '');
      fire.classList.toggle('ready', locked);
      coin.disabled = player.coins === 0 || !!player.lunge;
      takedown.hidden = !cqcCandidate;
      sabotage.hidden = missionEnded(mission) || !(security?.sabotage || sabotageCandidate(world));
      const progress = security?.sabotage ? Math.floor(security.sabotage.elapsed / SECURITY.panel.sabotageTime * 100) : 0;
      const percent = `${progress}%`;
      if (sabotage.style.getPropertyValue('--progress') !== percent) sabotage.style.setProperty('--progress', percent);

      for (const [button, label, active, key] of [
        [trigger, 'Quick-Tap', quickTap, 'M'], [suppressor, 'Suppressor', player.suppressed, 'Q'],
      ]) {
        const pressed = String(active);
        if (button.getAttribute('aria-pressed') === pressed) continue;
        button.setAttribute('aria-pressed', pressed);
        button.textContent = `${label}: ${active ? 'ON' : 'OFF'} (${key})`;
      }
      updateSummary(mission);
    },
  };
}
