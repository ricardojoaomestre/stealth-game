import { describe, expect, it, vi } from 'vitest';
import { createDoors, interactDoor } from '../systems/doorSystem.js';
import { createLighting, updateConcealment } from '../systems/lightingSystem.js';
import { createMission } from '../systems/missionSystem.js';
import { interactEnvironment } from '../systems/playerSystem.js';
import { createSecurity } from '../systems/securitySystem.js';
import { makeWorld } from '../test/fixtures.js';
import { createHud } from './hud.js';

function bindHud(audio) {
  const elements = new Map();
  const root = Object.assign(new EventTarget(), {
    querySelector(selector) {
      if (!elements.has(selector)) {
        const captured = new Set();
        const attrs = new Map(), styles = new Map();
        elements.set(selector, Object.assign(new EventTarget(), {
          disabled: false, hidden: false, dataset: {},
          classList: { toggle: vi.fn() },
          style: { getPropertyValue: name => styles.get(name), setProperty: (name, value) => styles.set(name, value) },
          getAttribute: name => attrs.get(name),
          setAttribute: (name, value) => attrs.set(name, value),
          showModal() { this.open = true; },
          getBoundingClientRect: () => ({ left: 20, right: 80, top: 10, bottom: 60 }),
          setPointerCapture: id => captured.add(id),
          hasPointerCapture: id => captured.has(id),
          releasePointerCapture: id => captured.delete(id),
        }));
      }
      return elements.get(selector);
    },
  });
  const enqueue = vi.fn();
  const setPeekHeld = vi.fn();
  const hud = createHud(root, { audio });
  hud.bind(enqueue, { next() {}, replay() {} }, setPeekHeld);
  function buttonEvent(button, type, { timeStamp, ...fields } = {}) {
    const event = Object.assign(new Event(type, { cancelable: true, bubbles: true }), fields);
    if (timeStamp !== undefined) Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    root.querySelector(`#btn-${button}`).dispatchEvent(event);
    return event;
  }
  return { root, hud, enqueue, setPeekHeld, buttonEvent, fireEvent: (...args) => buttonEvent('fire', ...args) };
}

describe('FIRE pill', () => {
  const touch = { pointerType: 'touch', pointerId: 7, clientX: 50, clientY: 35 };

  it('fires on a touch release without requiring a click and ignores the matching compatibility click', () => {
    const { fireEvent, enqueue } = bindHud();
    fireEvent('pointerdown', touch);
    fireEvent('pointerup', touch);
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('fire', { usePointer: false });
    fireEvent('click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
    fireEvent('click', { detail: 0 });
    expect(enqueue).toHaveBeenLastCalledWith('fire', { usePointer: true });
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it('does not fire if the touch slides off the pill or is canceled', () => {
    const { fireEvent, enqueue } = bindHud();
    fireEvent('pointerdown', touch);
    fireEvent('pointercancel', touch);
    fireEvent('pointerup', touch);
    fireEvent('pointerdown', touch);
    fireEvent('pointerup', { ...touch, clientX: 82 });
    fireEvent('click', { detail: 1 });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('does not activate a touch that began while the button was disabled', () => {
    const { root, fireEvent, enqueue } = bindHud();
    const fire = root.querySelector('#btn-fire');
    fire.disabled = true;
    fireEvent('pointerdown', touch);
    fire.disabled = false;
    fireEvent('pointerup', touch);
    fireEvent('click', { detail: 1, pointerType: 'touch' });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('HUD state', () => {
  const levels = { current: { codeName: 'Test Mission', parTime: 90 }, next: { id: 'next' } };
  const terminal = { id: 'terminal', type: 'SABOTAGE', label: 'Terminal', x: 0, y: 0, holdTime: 2 };

  it('updates FPS from rendered frame timestamps and discards time spent paused', () => {
    const { root, hud } = bindHud();
    const fps = root.querySelector('#fps-display');
    hud.resetFrameRate();
    for (let now = 0; now < 500; now += 20) hud.recordFrame(now);
    expect(fps.textContent).toBe('— FPS');
    hud.recordFrame(500);
    expect(fps.textContent).toBe('50 FPS');

    hud.resetFrameRate();
    hud.recordFrame(4000);
    hud.recordFrame(4250);
    expect(fps.textContent).toBe('— FPS');
    hud.recordFrame(4500);
    expect(fps.textContent).toBe('4 FPS');
  });

  it('uses the right pill for nearby switches, hauling, and dropping with matching desktop prompts', () => {
    const { root, hud, buttonEvent, enqueue } = bindHud();
    const world = makeWorld({
      mission: createMission([], { x: 500, y: 0 }),
      doors: createDoors([{ x: 35, y: -50, w: 12, h: 100 }]),
      ...createLighting([{ id: 'bulb', x: 0, y: 16, radius: 48 }],
        [{ id: 'switch', x: 30, y: 0, targetLightIds: ['bulb'] }]),
    });
    const el = id => root.querySelector(`#${id}`);
    const update = () => {
      updateConcealment(world);
      hud.update(world, { touch: true }, levels);
    };
    update();
    expect(el('light-status').textContent).toBe('LIT');
    expect(el('btn-environment')).toMatchObject({ textContent: 'SWITCH LIGHT', disabled: false, hidden: false });
    expect(el('environment-label').textContent).toBe('SWITCH LIGHT');
    expect(el('open-key').textContent).toBe('C');
    const touch = { pointerType: 'touch', pointerId: 7, isPrimary: false, clientX: 50, clientY: 35 };
    buttonEvent('environment', 'pointerdown', touch);
    buttonEvent('environment', 'pointerup', touch);
    buttonEvent('environment', 'click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('lightSwitch');
    interactEnvironment(world);
    world.bodies = [{ x: 18, y: 0 }];
    update();
    expect(el('light-status').textContent).toBe('HIDDEN');
    expect(el('btn-environment').textContent).toBe('DRAG');
    expect(el('environment-label').textContent).toBe('DRAG BODY');
    buttonEvent('environment', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenLastCalledWith('dragBody');
    interactEnvironment(world);
    world.player.fireCooldown = 1;
    update();
    expect(el('btn-environment').textContent).toBe('DROP');
    expect(el('environment-label').textContent).toBe('DROP BODY');
    expect(el('btn-peek').disabled).toBe(false);
    expect(el('btn-fire').disabled).toBe(false);
    buttonEvent('environment', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenLastCalledWith('dropBody');
  });

  it('reflects the saved SFX state and toggles it directly from the controls drawer', () => {
    const audio = { muted: true, setMuted: vi.fn(value => { audio.muted = value; }) };
    const { root, buttonEvent, enqueue } = bindHud(audio);
    const sfx = root.querySelector('#btn-sfx');
    expect(sfx.textContent).toBe('SFX: OFF');
    expect(sfx.getAttribute('aria-pressed')).toBe('false');
    buttonEvent('sfx', 'click');
    expect(audio.setMuted).toHaveBeenCalledExactlyOnceWith(false);
    expect(sfx.textContent).toBe('SFX: ON');
    expect(sfx.getAttribute('aria-pressed')).toBe('true');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('switches the right panel pill and keyboard hint to camera controls', () => {
    const { root, hud, buttonEvent, enqueue } = bindHud();
    const world = makeWorld({
      mission: createMission([], { x: 500, y: 0 }),
      security: createSecurity([{ id: 'cam_1', x: 110, y: 0, minAngle: 0, maxAngle: 0 }],
        [{ x: 44, y: 0, linkedCameraId: 'cam_1' }]),
    });
    const el = id => root.querySelector(`#${id}`);
    hud.update(world, { touch: true }, levels);
    expect(el('btn-sabotage')).toMatchObject({ textContent: 'DISABLE CAM', hidden: false, disabled: false });
    expect(el('sabotage-label').textContent).toBe('Disable camera');
    buttonEvent('sabotage', 'pointerdown', { pointerType: 'touch', button: 0 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('sabotage');
    world.player.x = -1;
    hud.update(world, { touch: true }, levels);
    expect(el('btn-sabotage')).toMatchObject({ hidden: true, disabled: true });
  });

  it('distinguishes locked, unlockable, and open doors, and shows collected cards', () => {
    const { root, hud, buttonEvent, enqueue } = bindHud();
    const el = id => root.querySelector(`#${id}`);
    const doors = createDoors([{ id: 'archive', x: 32, y: -50, w: 12, h: 100,
      hinge: 'top', keyColor: 'YELLOW', locked: true }]);
    const world = makeWorld({ doors, mission: createMission([terminal], { x: 200, y: 0 }) });
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('LOCKED (YELLOW KEY)');
    expect(el('btn-open')).toMatchObject({ textContent: 'LOCKED (YELLOW KEY)', disabled: false });
    buttonEvent('open', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('open');
    expect(el('card-yellow').hidden).toBe(true);
    world.player.keycards = new Set(['YELLOW']);
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('UNLOCK [F]');
    expect(el('btn-open')).toMatchObject({ textContent: 'UNLOCK', disabled: false, hidden: false });
    expect(el('card-yellow').hidden).toBe(false);
    doors[0].isOpen = true;
    hud.update(world, { touch: true }, levels);
    expect(el('btn-open').textContent).toBe('CLOSE');
  });

  it('allows dry-fire feedback from the FIRE pill only when the cooldown permits', () => {
    const { root, hud, fireEvent, enqueue } = bindHud();
    const world = makeWorld({ mission: createMission([], { x: 500, y: 0 }) });
    world.player.ammo = 0;
    hud.update(world, { touch: true }, levels);
    expect(root.querySelector('#btn-fire').disabled).toBe(false);
    fireEvent('click', { detail: 0 });
    world.player.fireCooldown = 0.1;
    hud.update(world, { touch: true }, levels);
    expect(root.querySelector('#btn-fire').disabled).toBe(true);
    fireEvent('click', { detail: 0 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('fire', { usePointer: true });
  });

  it('unlocks and closes on press without rewriting the button on unchanged frames', () => {
    const { root, hud, buttonEvent, enqueue } = bindHud();
    const doors = createDoors([{ x: 54, y: -50, w: 12, h: 100, keyColor: 'YELLOW', locked: true }]);
    const world = makeWorld({ doors, mission: createMission([terminal], { x: 200, y: 0 }) });
    world.player.keycards = new Set(['YELLOW']);
    enqueue.mockImplementation(action => { if (action === 'open') interactDoor(world); });
    const button = root.querySelector('#btn-open');
    let label;
    const setLabel = vi.fn(value => { label = value; });
    Object.defineProperty(button, 'textContent', { get: () => label, set: setLabel });
    const update = () => hud.update(world, { touch: true }, levels);
    update();
    update();
    expect(setLabel.mock.calls).toEqual([['UNLOCK']]);

    const touch = { pointerType: 'touch', button: 0, pointerId: 7, isPrimary: false };
    buttonEvent('open', 'pointerdown', { ...touch, timeStamp: 100 });
    expect(doors[0]).toMatchObject({ isOpen: true, locked: false });
    update();
    buttonEvent('open', 'touchstart', { timeStamp: 101 });
    buttonEvent('open', 'click', { detail: 1, timeStamp: 349 });
    expect(doors[0].isOpen).toBe(true);

    buttonEvent('open', 'pointerdown', { ...touch, timeStamp: 350 });
    expect(doors[0].isOpen).toBe(false);
    update();
    expect(setLabel.mock.calls).toEqual([['UNLOCK'], ['CLOSE'], ['OPEN']]);
  });

  it('updates touch actions and desktop prompts together', () => {
    const { root, hud } = bindHud();
    const world = makeWorld({ mission: createMission([terminal], { x: 200, y: 0, radius: 40 }) });
    const el = id => root.querySelector(`#${id}`);
    Object.assign(world.player, { ammo: 6, coins: 0, fireCooldown: 1 });
    hud.update(world, { moving: true }, levels);
    for (const id of ['fire', 'coin', 'reload', 'peek']) {
      expect(el(`btn-${id}`).disabled).toBe(true);
      expect(el(`key-${id}`).getAttribute('aria-disabled')).toBe('true');
    }
    for (const id of ['takedown', 'sabotage', 'hack', 'open']) {
      expect(el(`btn-${id}`).hidden).toBe(true);
      expect(el(`key-${id}`).hidden).toBe(true);
    }

    Object.assign(world.player, { ammo: 2, reserve: 3, coins: 1, fireCooldown: 0 });
    world.peekCandidate = { x: 26, y: 0 };
    hud.update(world, { peeking: true, moving: false }, levels);
    for (const id of ['fire', 'coin', 'reload', 'peek', 'hack']) {
      expect(el(`btn-${id}`).disabled).toBe(false);
      expect(el(`key-${id}`).getAttribute('aria-disabled')).toBe('false');
    }
    expect(el('btn-peek').getAttribute('aria-pressed')).toBe('true');
    expect(el('btn-hack').hidden).toBe(false);
    expect(el('btn-open').hidden).toBe(true);
  });

  it.each([
    ['COMPROMISED', 'failure', 'Spotted by Guard', true],
    ['COMPLETE', 'success', 'Extraction confirmed', false],
  ])('opens a debrief with stats for %s', (phase, outcome, reason, nextDisabled) => {
    const { hud, root } = bindHud();
    const mission = createMission([], { x: 200, y: 0, radius: 40 });
    Object.assign(mission, { phase, failureReason: 'Spotted by Guard', elapsed: 62 });
    Object.assign(mission.metrics, { shotsFired: 4, takedowns: 1 });
    hud.update(makeWorld({ mission }), {}, levels);
    const el = id => root.querySelector(`#${id}`);
    expect(el('mission-summary')).toMatchObject({ open: true, dataset: { outcome } });
    expect(el('summary-reason').textContent).toBe(reason);
    expect(el('summary-time').textContent).toBe('1:02 / 1:30 par');
    expect(el('summary-shots').textContent).toBe('4');
    expect(el('summary-takedowns').textContent).toBe('1');
    expect(el('btn-next-mission').disabled).toBe(nextDisabled);
  });
});

describe('touch action dock', () => {
  it.each(['open', 'takedown', 'sabotage', 'hack', 'fire', 'reload', 'coin', 'peek', 'environment'])
    ('keeps %s presses from bubbling to playfield input', action => {
      const { buttonEvent } = bindHud();
      for (const type of ['pointerdown', 'touchstart']) {
        const stopPropagation = vi.fn();
        buttonEvent(action, type, { stopPropagation });
        expect(stopPropagation).toHaveBeenCalledOnce();
      }
    });

  it.each(['takedown', 'reload', 'hack'])('accepts a secondary touch for %s without firing twice', action => {
    const { buttonEvent, enqueue } = bindHud();
    const touch = { pointerType: 'touch', pointerId: 7, isPrimary: false, clientX: 50, clientY: 35 };
    buttonEvent(action, 'pointerdown', touch);
    buttonEvent(action, 'pointerup', touch);
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(action);
    buttonEvent(action, 'click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('supports touchstart-only door taps and keyboard activation without duplicating long touches', () => {
    const { root, buttonEvent, enqueue } = bindHud();
    expect(buttonEvent('open', 'touchstart', { timeStamp: 100 }).defaultPrevented).toBe(true);
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('open');
    buttonEvent('open', 'click', { detail: 0, timeStamp: 200 });
    expect(enqueue).toHaveBeenCalledTimes(2);
    buttonEvent('open', 'click', { pointerType: 'touch', detail: 1, timeStamp: 600 });
    expect(enqueue).toHaveBeenCalledTimes(2);
    root.querySelector('#btn-open').disabled = true;
    buttonEvent('open', 'touchstart', { timeStamp: 700 });
    buttonEvent('open', 'click', { detail: 0, timeStamp: 701 });
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('holds peek until %s without toggling or firing', type => {
    const { buttonEvent, setPeekHeld, enqueue } = bindHud();
    const touch = { pointerType: 'touch', isPrimary: false, pointerId: 7, button: 0 };
    buttonEvent('peek', 'pointerdown', touch);
    expect(setPeekHeld).toHaveBeenCalledExactlyOnceWith(true);
    buttonEvent('peek', type, { ...touch, pointerId: 8 });
    expect(setPeekHeld).toHaveBeenCalledTimes(1);
    buttonEvent('peek', type, touch);
    buttonEvent('peek', 'click', { pointerType: 'touch', detail: 1 });
    expect(setPeekHeld.mock.calls).toEqual([[true], [false]]);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('does not trigger disabled touch or keyboard actions', () => {
    const { root, fireEvent, enqueue, buttonEvent, setPeekHeld } = bindHud();
    root.querySelector('#btn-fire').disabled = true;
    root.querySelector('#btn-peek').disabled = true;
    fireEvent('pointerup', { pointerType: 'touch', clientX: 50, clientY: 35 });
    fireEvent('click', { detail: 0 });
    buttonEvent('peek', 'pointerdown', { pointerType: 'touch', pointerId: 8, button: 0 });
    expect(enqueue).not.toHaveBeenCalled();
    expect(setPeekHeld).not.toHaveBeenCalled();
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
