import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INPUT } from '../config.js';
import { createInput } from './input.js';

function dispatch(target, type, fields) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  target.dispatchEvent(event);
  return event;
}

describe('distraction input', () => {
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

  it('snapshots a mobile stick vector and ignores stale mouse aim for the pill', () => {
    dispatch(canvas, 'pointermove', { pointerType: 'mouse', clientX: 120, clientY: 200 });
    const touch = { pointerType: 'touch', pointerId: 2, clientX: 270, clientY: 200 };
    dispatch(canvas, 'pointerdown', touch);
    dispatch(canvas, 'pointermove', { ...touch, clientY: 225 });
    input.enqueue('throwCoin', { usePointer: false });
    dispatch(canvas, 'pointerup', touch);
    input.enqueue('throwCoin', { usePointer: false });
    expect(input.drainActions()).toEqual([
      { type: 'throwCoin', aim: { kind: 'angle', angle: Math.PI / 2 } },
      { type: 'throwCoin', aim: { kind: 'auto' } },
    ]);
  });
});
