import { describe, expect, it, vi } from 'vitest';
import { createHud } from './hud.js';

function bindHud() {
  const elements = new Map();
  const root = Object.assign(new EventTarget(), {
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, Object.assign(new EventTarget(), {
          getBoundingClientRect: () => ({ left: 20, right: 80, top: 10, bottom: 60 }),
        }));
      }
      return elements.get(selector);
    },
  });
  const enqueue = vi.fn();
  createHud(root).bind(enqueue, { next() {}, replay() {} });
  function buttonEvent(button, type, fields) {
    root.querySelector(`#btn-${button}`).dispatchEvent(Object.assign(new Event(type), fields));
  }
  return { enqueue, buttonEvent, fireEvent: (...args) => buttonEvent('fire', ...args) };
}

describe('FIRE pill', () => {
  it('fires on a touch release without requiring a click and ignores the matching compatibility click', () => {
    const { fireEvent, enqueue } = bindHud();
    fireEvent('pointerup', { pointerType: 'touch', clientX: 50, clientY: 35 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('fire', { usePointer: false });
    fireEvent('click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
    fireEvent('click', { detail: 0 });
    expect(enqueue).toHaveBeenLastCalledWith('fire', { usePointer: true });
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it('does not fire if the touch slides off the pill or is canceled', () => {
    const { fireEvent, enqueue } = bindHud();
    fireEvent('pointercancel', { pointerType: 'touch', clientX: 50, clientY: 35 });
    fireEvent('pointerup', { pointerType: 'touch', clientX: 82, clientY: 35 });
    fireEvent('click', { detail: 1 });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('touch action dock', () => {
  it.each(['takedown', 'peek', 'crouch', 'reload'])('accepts a secondary touch for %s without firing twice', action => {
    const { buttonEvent, enqueue } = bindHud();
    buttonEvent(action, 'pointerup', { pointerType: 'touch', isPrimary: false, clientX: 50, clientY: 35 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(action);
    buttonEvent(action, 'click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('starts sabotage on touch press and keeps keyboard activation', () => {
    const { buttonEvent, enqueue } = bindHud();
    buttonEvent('sabotage', 'pointerdown', { pointerType: 'touch', isPrimary: false, button: 0 });
    buttonEvent('sabotage', 'click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('sabotage');
    buttonEvent('sabotage', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenCalledTimes(2);
  });
});
