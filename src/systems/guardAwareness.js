import { GUARD } from '../config.js';
import { clamp } from '../core/math.js';

export const isGuardActive = (guard, player) =>
  !(guard.stun > 0) && !(guard.koTimer > 0) && player.lunge?.guard !== guard;
export const hasAlertSight = guard => guard.state === 'ALERT' && guard.seesPlayer;

export function rememberPlayerPosition({ security }, { x, y }) {
  if (security) security.lastKnownPosition = { x, y };
}

export function setGuardTarget(guard, { x, y }, kind, refresh = false) {
  if (refresh || guard.target?.kind !== kind) guard.response = null;
  guard.target = { x, y, kind };
}

export function alertGuard(world, guard, point, kind, { redirect = false, cause } = {}) {
  const newlyAlerted = guard.state !== 'ALERT';
  if (newlyAlerted || (cause && !guard.seesPlayer)) {
    guard.alertCause = cause ?? (kind === 'body' ||
      (kind === 'player' && guard.bodyLead) ? 'body' : 'guard');
    guard.bodyLead = false;
  }
  if (newlyAlerted) {
    guard.alertShout = { x: guard.x, y: guard.y };
    guard.alarmChecked = false;
    guard.response = null;
    guard.pace = 0;
    guard.alertReact = GUARD.alertReactTime;
  } else if (redirect) {
    guard.response = null;
  }
  guard.state = 'ALERT';
  guard.suspicion = 1;
  setGuardTarget(guard, point, kind);
  if (newlyAlerted) world.audio?.playGuardAlert();
}

export function noteDetection({ mission }, cause) {
  if (!mission) return;
  mission.firstDetectionCause ??= cause;
  mission.metrics.detections++;
}

export function recordDetection(world, guard) {
  if (guard.confirmedDetection) return;
  guard.confirmedDetection = true;
  noteDetection(world, guard.alertCause ?? 'guard');
}

export function addSuspicion(world, guard, point, kind, gain) {
  if (guard.state === 'ALERT') return;
  const suspicion = clamp(guard.suspicion + gain, 0, 1);
  if (suspicion >= 1 - 1e-9) {
    alertGuard(world, guard, point, kind);
    return;
  }
  guard.suspicion = suspicion;
  const newlySuspicious = suspicion >= GUARD.suspiciousThreshold && guard.state !== 'SUSPICIOUS';
  if (suspicion >= GUARD.suspiciousThreshold) {
    if (guard.state === 'PATROL') guard.pace = 0;
    guard.state = 'SUSPICIOUS';
  }
  if (kind === 'player' || !guard.seesPlayer) {
    // Glimpses can replace the target before confirming detection. Keep the
    // body lead through those glimpses, but not through unrelated new clues.
    if (kind !== 'player') guard.bodyLead = kind === 'body';
    setGuardTarget(guard, point, kind, kind !== 'player');
  }
  if (newlySuspicious) world.audio?.playGuardSuspicious();
}
