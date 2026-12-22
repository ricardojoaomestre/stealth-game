import { INPUT, MOVEMENT } from '../config.js';
import { clamp } from './math.js';

const KEY_ACTIONS = {
  KeyF: 'interact', KeyX: 'interact', KeyC: 'interactSecondary', KeyQ: 'suppressor',
  KeyR: 'reload', KeyT: 'reset', KeyM: 'triggerMode', KeyG: 'throwCoin', KeyE: 'peek',
};
const DIRECTION_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const RUN_KEYS = ['ShiftLeft', 'ShiftRight'];
const autoAim = { kind: 'auto' };
const walkTilt = MOVEMENT.defaultWalkSpeed / MOVEMENT.maxRunSpeed;
const walkSpan = INPUT.sprintThreshold - INPUT.moveDeadzone;

function makeStick() {
  return {
    id: null, x: 0, y: 0, dx: 0, dy: 0, tilt: 0, magnitude: 0, travel: 0, started: 0, fired: false, sprintHold: null,
  };
}

function mapMoveStick(magnitude, sprinting) {
  if (magnitude <= INPUT.moveDeadzone) return { tilt: 0, silent: true };
  if (!sprinting || magnitude <= INPUT.sprintThreshold) {
    const walkNorm = clamp((Math.min(magnitude, INPUT.sprintThreshold) - INPUT.moveDeadzone) / walkSpan, 0, 1);
    return { tilt: walkTilt * Math.pow(walkNorm, INPUT.walkResponse), silent: true };
  }
  const sprintNorm = (magnitude - INPUT.sprintThreshold) / (1 - INPUT.sprintThreshold);
  return { tilt: walkTilt + (1 - walkTilt) * sprintNorm, silent: false };
}

export function createInput(canvas, { onPlayfieldPress, touch = false, aimFromStick } = {}) {
  const keys = new Set();
  const actions = [];
  const sticks = { move: makeStick(), aim: makeStick() };
  const mouse = { id: null, x: NaN, y: NaN, lastActive: -Infinity };
  let outerRingFire = INPUT.outerRingFire;
  let quickTap = false;
  let triggerBlocked = false;
  let peekHeld = false;
  let usingTouch = touch;

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width };
  }

  function moveStick(stick, point, aiming = false) {
    const dx = point.x - stick.x;
    const dy = point.y - stick.y;
    const distance = Math.hypot(dx, dy);
    stick.travel = Math.max(stick.travel, distance);
    const radius = aiming ? INPUT.aimStickRadius : INPUT.stickRadius;
    stick.magnitude = Math.min(1, distance / radius);
    if (aiming) {
      const norm = clamp((stick.magnitude - INPUT.deadzone) / (1 - INPUT.deadzone), 0, 1);
      stick.tilt = Math.pow(norm, INPUT.aimResponse);
    } else {
      stick.tilt = stick.magnitude > INPUT.moveDeadzone ? stick.magnitude : 0;
    }
    stick.dx = stick.tilt ? dx / distance : 0;
    stick.dy = stick.tilt ? dy / distance : 0;
  }

  function updateMouse(point, now) {
    const moved = point.x !== mouse.x || point.y !== mouse.y;
    if (moved) mouse.lastActive = now;
    mouse.x = point.x;
    mouse.y = point.y;
    return moved;
  }

  function getStickAim() {
    const { aim } = sticks;
    if (!aim.tilt) return autoAim;
    // The right stick keeps its relative gesture and trigger thresholds. The
    // renderer can map that screen direction to the player's ground plane.
    const angle = aimFromStick?.(aim.dx, aim.dy) ?? Math.atan2(aim.dy, aim.dx);
    return { kind: 'angle', angle, strength: aim.tilt };
  }

  function getAim(now) {
    if (sticks.aim.id !== null) return getStickAim();
    if (mouse.id !== null || now - mouse.lastActive < INPUT.pointerIdleMs) {
      return { kind: 'pointer', x: mouse.x, y: mouse.y };
    }
    return autoAim;
  }

  const isAiming = () => keys.has('Space') || mouse.id !== null || sticks.aim.id !== null;

  function enqueue(type, { now = performance.now(), aim, usePointer = true } = {}) {
    if (type === 'fire' || type === 'throwCoin') {
      const direction = aim ?? (usePointer ? getAim(now) : getStickAim());
      // The fixed step may consume a release-to-fire action after the hold has ended.
      actions.push(type === 'fire' ? { type, aim: direction, aiming: isAiming() } : { type, aim: direction });
    } else {
      actions.push({ type });
    }
  }

  function onPointerDown(event) {
    if (event.target !== canvas) return;
    const playfieldMouse = event.pointerType !== 'touch';
    if (playfieldMouse && (event.button !== 0 || mouse.id !== null)) return;
    const point = localPoint(event);
    const now = performance.now();
    onPlayfieldPress?.();

    if (playfieldMouse) {
      canvas.focus({ preventScroll: true });
      mouse.id = event.pointerId;
      updateMouse(point, now);
      mouse.lastActive = now;
    } else {
      const stick = point.x < point.width / 2 ? sticks.move : sticks.aim;
      if (stick.id !== null) return;
      Object.assign(stick, makeStick(), { id: event.pointerId, x: point.x, y: point.y, started: now });
      if (stick === sticks.aim) triggerBlocked = false;
    }

    canvas.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event) {
    const point = localPoint(event);
    const now = performance.now();
    if (event.pointerType !== 'touch') {
      if (updateMouse(point, now)) usingTouch = false;
      return;
    }
    const { move, aim } = sticks;
    if (move.id === event.pointerId) moveStick(move, point);
    if (aim.id !== event.pointerId) return;

    moveStick(aim, point, true);
    if (!outerRingFire || triggerBlocked) return;
    if (aim.magnitude >= INPUT.outerTrigger && !aim.fired) {
      enqueue('fire', { now });
      aim.fired = true;
    } else if (aim.magnitude < INPUT.outerTrigger - INPUT.triggerHysteresis) {
      aim.fired = false;
    }
  }

  function endPointer(event, cancelled) {
    const { move, aim } = sticks;
    const now = performance.now();
    if (mouse.id === event.pointerId) {
      if (!cancelled) {
        updateMouse(localPoint(event), now);
        enqueue('fire', { now });
      }
      mouse.id = null;
    }
    if (move.id === event.pointerId) Object.assign(move, makeStick());
    if (aim.id === event.pointerId) {
      if (!cancelled && quickTap && !triggerBlocked) {
        moveStick(aim, localPoint(event), true);
        if (now - aim.started < INPUT.quickTapMs && aim.travel < INPUT.quickTapTravel) enqueue('fire', { now });
      }
      Object.assign(aim, makeStick());
    }
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }

  function reset() {
    const captured = [mouse.id, sticks.move.id, sticks.aim.id];
    keys.clear();
    actions.length = 0;
    peekHeld = false;
    mouse.id = null;
    mouse.lastActive = -Infinity;
    Object.assign(sticks.move, makeStick());
    Object.assign(sticks.aim, makeStick());
    for (const id of captured) {
      if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
  }

  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest?.('input, select, textarea, [contenteditable]')) return;
    const { code } = event;
    const action = KEY_ACTIONS[code];
    if (code === 'Space') {
      if (event.target.closest?.('button, a')) return;
      event.preventDefault();
    } else if (!action && !DIRECTION_KEYS.includes(code) && !RUN_KEYS.includes(code)) {
      return;
    }
    usingTouch = false;
    if (event.repeat || keys.has(code)) return;
    keys.add(code);
    if (action) enqueue(action);
  });

  window.addEventListener('keyup', event => {
    if (event.code === 'Space' && keys.has('Space')) {
      event.preventDefault();
      enqueue('fire');
    }
    keys.delete(event.code);
  });

  window.addEventListener('pointerdown', event => { usingTouch = event.pointerType === 'touch'; }, true);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', event => endPointer(event, false));
  canvas.addEventListener('pointercancel', event => endPointer(event, true));
  canvas.addEventListener('lostpointercapture', event => endPointer(event, true));
  // mousedown also sees the right button if the left button is already held to aim.
  canvas.addEventListener('mousedown', event => {
    if (event.target !== canvas || event.button !== 2) return;
    const { x, y } = localPoint(event);
    onPlayfieldPress?.();
    canvas.focus({ preventScroll: true });
    Object.assign(mouse, { x, y, lastActive: performance.now() });
    enqueue('throwCoin', { aim: { kind: 'pointer', x, y } });
  });
  canvas.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'touch' && mouse.id === null) mouse.lastActive = -Infinity;
  });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });

  return {
    sticks,
    enqueue,
    getAim,
    get usingTouch() { return usingTouch; },
    reset,
    isAiming,
    isPeeking: () => keys.has('KeyE') || peekHeld,
    setPeekHeld(held) {
      if (held && !peekHeld) enqueue('peek');
      peekHeld = held;
    },
    get outerRingFire() { return outerRingFire; },
    get quickTap() { return quickTap; },
    toggleOuterRing() {
      outerRingFire = !outerRingFire;
      if (outerRingFire) quickTap = false;
      triggerBlocked = sticks.aim.id !== null;
    },
    toggleTrigger() {
      quickTap = !quickTap;
      if (quickTap) outerRingFire = false;
      triggerBlocked = sticks.aim.id !== null;
    },
    drainActions: () => actions.splice(0),
    getMovement(now = performance.now()) {
      const { move } = sticks;
      if (move.id !== null) {
        // Keep the inner band silent; sprint only after the thumb holds the outer rim.
        const pastRim = move.magnitude > INPUT.sprintThreshold && move.tilt > 0;
        if (!pastRim) move.sprintHold = null;
        else if (move.sprintHold === null) move.sprintHold = now;
        const sprinting = pastRim && now - move.sprintHold >= INPUT.sprintHoldMs;
        return { x: move.dx, y: move.dy, ...mapMoveStick(move.magnitude, sprinting) };
      }
      const x = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
      const y = Number(keys.has('KeyS')) - Number(keys.has('KeyW'));
      const magnitude = Math.hypot(x, y);
      return {
        x: magnitude ? x / magnitude : 0,
        y: magnitude ? y / magnitude : 0,
        tilt: magnitude ? 1 : 0,
        silent: !RUN_KEYS.some(code => keys.has(code)),
      };
    },
  };
}
