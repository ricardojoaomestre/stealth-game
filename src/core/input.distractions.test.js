import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INPUT, MOVEMENT } from '../config.js';
import { updatePlayer } from '../systems/playerSystem.js';
import { makeWorld, STEP } from '../test/fixtures.js';
import { createInput } from './input.js';

function dispatch(target, type, fields) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  target.dispatchEvent(event);
  return event;
}

describe('playfield input', () => {
  let canvas, input, now;

  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const captured = new Set();
    canvas = Object.assign(new EventTarget(), {
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 400 }),
      focus: vi.fn(),
      setPointerCapture: id => captured.add(id),
      hasPointerCapture: id => captured.has(id),
      releasePointerCapture: id => captured.delete(id),
    });
    input = createInput(canvas);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('queues the same primary action for F and X, and a distinct fallback for C', () => {
    for (const code of ['KeyF', 'KeyX', 'KeyC']) {
      dispatch(window, 'keydown', { code });
      dispatch(window, 'keydown', { code, repeat: true });
      dispatch(window, 'keyup', { code });
    }
    expect(input.drainActions()).toEqual([
      { type: 'interact' }, { type: 'interact' }, { type: 'interactSecondary' },
    ]);
  });

  it('snapshots the active pointer on G, ignores key repeat, and falls back when idle', () => {
    const key = { code: 'KeyG' };
    dispatch(canvas, 'pointermove', { pointerType: 'mouse', clientX: 260, clientY: 210 });
    dispatch(window, 'keydown', key);
    dispatch(window, 'keydown', { ...key, repeat: true });
    dispatch(window, 'keyup', key);
    now += INPUT.pointerIdleMs;
    dispatch(window, 'keydown', key);
    expect(input.drainActions()).toEqual([
      { type: 'throwCoin', aim: { kind: 'pointer', x: 250, y: 190 } },
      { type: 'throwCoin', aim: { kind: 'auto' } },
    ]);
  });

  it('uses the right-click location and does not also fire the gun', () => {
    const click = { pointerType: 'mouse', pointerId: 1, button: 2, clientX: 100, clientY: 200 };
    dispatch(canvas, 'pointerdown', click);
    dispatch(canvas, 'mousedown', click);
    expect(dispatch(canvas, 'contextmenu', click).defaultPrevented).toBe(true);
    dispatch(canvas, 'pointerup', click);
    expect(input.drainActions()).toEqual([{ type: 'throwCoin', aim: { kind: 'pointer', x: 90, y: 180 } }]);
  });

  it('only captures joystick presses that start on the playfield itself', () => {
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 270, clientY: 200 };
    const press = Object.assign(new Event('pointerdown', { bubbles: true }), touch);
    Object.defineProperty(press, 'target', { value: new EventTarget() });
    canvas.dispatchEvent(press);
    expect(input.sticks.aim.id).toBeNull();
    expect(canvas.hasPointerCapture(touch.pointerId)).toBe(false);

    dispatch(canvas, 'pointerdown', touch);
    expect(input.sticks.aim.id).toBe(touch.pointerId);
    expect(canvas.hasPointerCapture(touch.pointerId)).toBe(true);
  });

  it('snapshots a mobile stick vector and ignores stale mouse aim for the pill', () => {
    dispatch(canvas, 'pointermove', { pointerType: 'mouse', clientX: 120, clientY: 200 });
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 270, clientY: 200 };
    dispatch(canvas, 'pointerdown', touch);
    dispatch(canvas, 'pointermove', { ...touch, clientY: 225 });
    input.enqueue('throwCoin', { usePointer: false });
    dispatch(canvas, 'pointerup', touch);
    input.enqueue('throwCoin', { usePointer: false });
    expect(input.drainActions()).toEqual([
      { type: 'throwCoin', aim: { kind: 'angle', angle: Math.PI / 2, strength: expect.any(Number) } },
      { type: 'throwCoin', aim: { kind: 'auto' } },
    ]);
  });

  it('curves the 85px aim stick and only fires via the pill by default, even at full extension', () => {
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 270, clientY: 200 };
    dispatch(canvas, 'pointerdown', touch);
    dispatch(canvas, 'pointermove', { ...touch, clientX: 312.5 });
    expect(input.sticks.aim.magnitude).toBe(0.5);
    expect(input.getAim(now)).toEqual({ kind: 'angle', angle: 0, strength: Math.pow((0.5 - 0.12) / 0.88, 1.35) });
    dispatch(canvas, 'pointermove', { ...touch, clientY: 285 });
    expect(input.drainActions()).toEqual([]);
    input.enqueue('fire', { usePointer: false });
    dispatch(canvas, 'pointerup', { ...touch, clientY: 285 });
    expect(input.drainActions()).toEqual([
      { type: 'fire', aim: { kind: 'angle', angle: Math.PI / 2, strength: 1 }, aiming: true },
    ]);
    dispatch(canvas, 'pointerdown', touch);
    dispatch(canvas, 'pointerup', touch);
    expect(input.drainActions()).toEqual([]);
  });

  it('supports opt-in outer-ring firing with hysteresis and no shot on release or cancellation', () => {
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 270, clientY: 200 };
    const drag = clientY => dispatch(canvas, 'pointermove', { ...touch, clientY });
    input.toggleOuterRing();
    dispatch(canvas, 'pointerdown', touch);
    drag(270);
    expect(input.drainActions()).toEqual([]);
    drag(285);
    drag(270);
    drag(285);
    expect(input.drainActions()).toHaveLength(1);
    drag(260);
    drag(285);
    expect(input.drainActions()).toHaveLength(1);
    dispatch(canvas, 'pointercancel', touch);
    expect(input.drainActions()).toEqual([]);
    expect(input.isAiming()).toBe(false);
  });

  it('walks silently through the inner movement ring and only sprints past it', () => {
    const world = makeWorld();
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 100, clientY: 120 };
    const drag = magnitude => {
      dispatch(canvas, 'pointermove', { ...touch, clientX: touch.clientX + INPUT.stickRadius * magnitude });
      return input.getMovement();
    };
    const hold = (magnitude, frames = 120) => {
      drag(magnitude);
      let movement = input.getMovement();
      for (let i = 0; i < frames; i++) {
        now += STEP * 1000;
        movement = input.getMovement();
        updatePlayer(world, { movement, aiming: false, aim: { kind: 'auto' } }, STEP);
      }
      return movement;
    };
    dispatch(canvas, 'pointerdown', touch);
    expect(drag(INPUT.moveDeadzone * 0.5).tilt).toBe(0);

    const midWalk = 0.5;
    const walkNorm = (midWalk - INPUT.moveDeadzone) / (INPUT.sprintThreshold - INPUT.moveDeadzone);
    expect(drag(midWalk).tilt).toBeCloseTo(
      MOVEMENT.defaultWalkSpeed / MOVEMENT.maxRunSpeed * Math.pow(walkNorm, INPUT.walkResponse),
    );
    expect(hold(0.75).silent).toBe(true);
    expect(world.player.speed).toBeLessThan(MOVEMENT.defaultWalkSpeed);
    expect(world.ripples).toHaveLength(0);
    expect(hold(INPUT.sprintThreshold).silent).toBe(true);
    expect(world.player.speed).toBeCloseTo(MOVEMENT.defaultWalkSpeed);
    expect(hold(0.75).silent).toBe(true);

    expect(drag(1).silent).toBe(true);
    now += INPUT.sprintHoldMs - 1;
    expect(input.getMovement().silent).toBe(true);
    now += 1;
    expect(input.getMovement().silent).toBe(false);
    expect(hold(1).silent).toBe(false);
    expect(world.player.speed).toBe(MOVEMENT.maxRunSpeed);
    expect(world.ripples.length).toBeGreaterThan(0);

    expect(hold(0.75).silent).toBe(true);
    world.ripples.length = 0;
    expect(hold(1, 8).silent).toBe(true);
    expect(world.player.speed).toBeLessThanOrEqual(MOVEMENT.defaultWalkSpeed);
    expect(world.ripples).toHaveLength(0);
    expect(hold(0.75).silent).toBe(true);
    expect(world.player.speed).toBeLessThan(MOVEMENT.defaultWalkSpeed);
    dispatch(canvas, 'pointercancel', touch);
    expect(input.getMovement().tilt).toBe(0);
  });

  it('walks with WASD unless either Shift key is held', () => {
    dispatch(window, 'keydown', { code: 'KeyW' });
    expect(input.getMovement()).toEqual({ x: 0, y: -1, tilt: 1, silent: true });
    for (const code of ['ShiftLeft', 'ShiftRight']) {
      dispatch(window, 'keydown', { code });
      expect(input.getMovement().silent).toBe(false);
      dispatch(window, 'keyup', { code });
      expect(input.getMovement().silent).toBe(true);
    }
    dispatch(window, 'keyup', { code: 'KeyW' });
    expect(input.getMovement().tilt).toBe(0);
  });

  it('points the player at the mouse without walking, even with Shift held', () => {
    const world = makeWorld();
    const view = { x: -100, y: -100 };
    const point = clientY => dispatch(canvas, 'pointermove', { pointerType: 'mouse', clientX: 110, clientY });
    const step = () => updatePlayer(world, {
      movement: input.getMovement(), aiming: input.isAiming(), aim: input.getAim(now), view,
    }, STEP);

    point(320);
    for (let i = 0; i < 60; i++) step();
    expect(world.player.angle).toBeCloseTo(Math.PI / 2, 1);
    expect(world.player).toMatchObject({ x: 0, y: 0, speed: 0 });

    dispatch(window, 'keydown', { code: 'ShiftLeft' });
    point(40);
    for (let i = 0; i < 60; i++) step();
    expect(world.player.angle).toBeCloseTo(-Math.PI / 2, 1);
    expect(world.player).toMatchObject({ x: 0, y: 0, speed: 0 });
  });

  it('queues peek once for a body drop even if the hold ends before the next tick', () => {
    const key = { code: 'KeyE' };
    dispatch(window, 'keydown', key);
    dispatch(window, 'keydown', { ...key, repeat: true });
    expect(input.isPeeking()).toBe(true);
    dispatch(window, 'keyup', key);
    expect(input.isPeeking()).toBe(false);
    expect(input.drainActions()).toEqual([{ type: 'peek' }]);
    input.setPeekHeld(true);
    expect(input.isPeeking()).toBe(true);
    input.setPeekHeld(false);
    expect(input.drainActions()).toEqual([{ type: 'peek' }]);
    input.setPeekHeld(true);
    dispatch(window, 'blur', {});
    expect(input.isPeeking()).toBe(false);
    expect(input.drainActions()).toEqual([]);
  });

  it('records whether aim was held when firing, including releases before the next tick', () => {
    const key = { code: 'Space' };
    const mouse = { pointerType: 'mouse', pointerId: 1, button: 0, clientX: 120, clientY: 200 };
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 270, clientY: 200 };
    const left = { ...touch, clientX: 100 };
    dispatch(canvas, 'pointerdown', left);
    expect(input.isAiming()).toBe(false);
    dispatch(canvas, 'pointerup', left);

    input.enqueue('fire');
    dispatch(window, 'keydown', key);
    expect(input.isAiming()).toBe(true);
    dispatch(window, 'keyup', key);
    dispatch(canvas, 'pointerdown', mouse);
    expect(input.isAiming()).toBe(true);
    dispatch(canvas, 'pointerup', mouse);
    input.toggleTrigger();
    dispatch(canvas, 'pointerdown', touch);
    expect(input.isAiming()).toBe(true);
    dispatch(canvas, 'pointerup', touch);
    expect(input.isAiming()).toBe(false);
    expect(input.drainActions()).toEqual([
      { type: 'fire', aim: { kind: 'auto' }, aiming: false },
      { type: 'fire', aim: { kind: 'auto' }, aiming: true },
      { type: 'fire', aim: { kind: 'pointer', x: 110, y: 180 }, aiming: true },
      { type: 'fire', aim: { kind: 'auto' }, aiming: true },
    ]);
  });
});
