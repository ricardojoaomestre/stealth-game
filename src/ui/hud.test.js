import { describe, expect, it, vi } from 'vitest';
import { createDoors } from '../systems/doorSystem.js';
import { createLighting, updateConcealment } from '../systems/lightingSystem.js';
import { createMission } from '../systems/missionSystem.js';
import { interactContext } from '../systems/playerSystem.js';
import { createSecurity } from '../systems/securitySystem.js';
import { makeWorld } from '../test/fixtures.js';
import { createHud } from './hud.js';

function bindHud(audio, progression = { next() {}, replay() {} }) {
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
          replaceChildren(...nodes) { this.children = nodes; },
          ownerDocument: {
            createElement: () => {
              const attrs = new Map();
              return {
                disabled: false, dataset: {}, children: [], className: '',
                setAttribute: (name, value) => attrs.set(name, value),
                getAttribute: name => attrs.get(name),
                append(...nodes) { this.children.push(...nodes); },
              };
            },
          },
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
  hud.bind(enqueue, progression, setPeekHeld);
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

  it('shows doors ahead of switches and body actions with a matching secondary prompt', () => {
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
    expect(el('presence-status').dataset).toMatchObject({ noise: 'silent', concealment: 'lit' });
    expect(el('btn-interact')).toMatchObject({ textContent: 'OPEN', disabled: false });
    expect(el('interact-label').textContent).toBe('OPEN');
    expect(el('interact-secondary-label').textContent).toBe('SWITCH LIGHT');
    expect(interactContext(world, false, true)).toBe(true);
    expect(world.doors[0].isOpen).toBe(false);
    world.doors.length = 0;
    world.lightSwitches.length = 0;
    world.bodies = [{ x: 18, y: 0 }];
    update();
    expect(el('presence-status').dataset.concealment).toBe('hidden');
    expect(el('btn-interact').textContent).toBe('DRAG');
    expect(el('interact-label').textContent).toBe('DRAG BODY');
    expect(el('key-interact-secondary').hidden).toBe(true);
    buttonEvent('interact', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('interact');
    interactContext(world, false);
    world.player.fireCooldown = 1;
    update();
    expect(el('btn-interact').textContent).toBe('DROP');
    expect(el('interact-label').textContent).toBe('DROP BODY');
    expect(el('btn-peek').disabled).toBe(false);
    expect(el('btn-fire').disabled).toBe(false);
    expect(interactContext(world, false)).toBe(true);
    expect(world.player.draggedBody).toBeNull();
  });

  it('drives the alert vignette and alarm countdown from the current threat', () => {
    const { root, hud } = bindHud();
    const world = makeWorld({
      mission: createMission([], { x: 500, y: 0 }),
      security: createSecurity(),
      guards: [],
    });
    const el = id => root.querySelector(`#${id}`);
    hud.update(world, {}, levels);
    expect(el('alert-vignette').dataset.level).toBe('CALM');
    expect(el('alarm-countdown').hidden).toBe(true);
    world.guards = [{ state: 'SUSPICIOUS' }];
    hud.update(world, {}, levels);
    expect(el('alert-vignette').dataset.level).toBe('SUSPICIOUS');
    world.guards = [{ state: 'ALERT', seesPlayer: true }];
    hud.update(world, {}, levels);
    expect(el('alert-vignette').dataset.level).toBe('ALERT');
    world.security.alarmActive = true;
    world.security.alarmTimer = 12.2;
    world.security.level = 2;
    hud.update(world, {}, levels);
    expect(el('alert-vignette').dataset.level).toBe('ALARM');
    expect(el('alarm-countdown').hidden).toBe(false);
    expect(el('alarm-countdown').textContent).toBe('ALARM 13');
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
    expect(el('btn-interact')).toMatchObject({ textContent: 'DISABLE CAM', disabled: false });
    expect(el('interact-label').textContent).toBe('DISABLE CAM');
    buttonEvent('interact', 'pointerdown', { pointerType: 'touch', button: 0 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('interact');
    world.player.x = -1;
    hud.update(world, { touch: true }, levels);
    expect(el('btn-interact')).toMatchObject({ textContent: 'ACT', disabled: true });
  });

  it('distinguishes locked, unlockable, and open doors, and shows collected cards', () => {
    const { root, hud, buttonEvent, enqueue } = bindHud();
    const el = id => root.querySelector(`#${id}`);
    const doors = createDoors([{ id: 'archive', x: 32, y: -50, w: 12, h: 100,
      hinge: 'top', keyColor: 'YELLOW', locked: true }]);
    const world = makeWorld({ doors, mission: createMission([], { x: 200, y: 0 }) });
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('LOCKED (YELLOW KEY)');
    expect(el('btn-interact')).toMatchObject({ textContent: 'LOCKED', disabled: false });
    expect(el('key-interact-secondary').hidden).toBe(true);
    buttonEvent('interact', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('interact');
    expect(el('card-yellow').hidden).toBe(true);
    world.player.keycards = new Set(['YELLOW', 'CYAN']);
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('UNLOCK [F]');
    expect(el('btn-interact')).toMatchObject({ textContent: 'UNLOCK', disabled: false });
    expect(el('card-yellow').hidden).toBe(false);
    expect(el('card-cyan').hidden).toBe(false);
    expect(el('card-red').hidden).toBe(true);
    doors[0].isOpen = true;
    hud.update(world, { touch: true }, levels);
    expect(el('btn-interact').textContent).toBe('CLOSE');
    hud.showLevel({ ...levels, world: makeWorld(), options: () => [] }, false);
    for (const color of ['yellow', 'red', 'cyan']) expect(el(`card-${color}`).hidden).toBe(true);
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
    const world = makeWorld({ doors, mission: createMission([], { x: 200, y: 0 }) });
    world.player.keycards = new Set(['YELLOW']);
    enqueue.mockImplementation(action => { if (action === 'interact') interactContext(world, false); });
    const button = root.querySelector('#btn-interact');
    let label;
    const setLabel = vi.fn(value => { label = value; });
    Object.defineProperty(button, 'textContent', { get: () => label, set: setLabel });
    const update = () => hud.update(world, { touch: true }, levels);
    update();
    update();
    expect(setLabel.mock.calls).toEqual([['UNLOCK']]);

    const touch = { pointerType: 'touch', button: 0, pointerId: 7, isPrimary: false };
    buttonEvent('interact', 'pointerdown', { ...touch, timeStamp: 100 });
    expect(doors[0]).toMatchObject({ isOpen: true, locked: false });
    update();
    buttonEvent('interact', 'touchstart', { timeStamp: 101 });
    buttonEvent('interact', 'click', { detail: 1, timeStamp: 349 });
    expect(doors[0].isOpen).toBe(true);

    buttonEvent('interact', 'pointerdown', { ...touch, timeStamp: 350 });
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
    expect(el('btn-interact')).toMatchObject({ disabled: true, textContent: 'ACT' });

    Object.assign(world.player, { ammo: 2, reserve: 3, coins: 1, fireCooldown: 0 });
    world.peekCandidate = { x: 26, y: 0 };
    hud.update(world, { peeking: true, moving: false }, levels);
    for (const id of ['fire', 'coin', 'reload', 'peek', 'interact']) {
      expect(el(`btn-${id}`).disabled).toBe(false);
      expect(el(`key-${id}`).getAttribute('aria-disabled')).toBe('false');
    }
    expect(el('btn-peek').getAttribute('aria-pressed')).toBe('true');
    expect(el('btn-interact').textContent).toBe('HACK');
    expect(el('interact-label').textContent).toBe('HACK');
  });

  it.each([
    ['COMPROMISED', 'failure', 'Spotted by Guard', true],
    ['COMPLETE', 'success', 'Clean Infiltration — Zero Alarms', false],
  ])('opens a debrief with stats for %s', (phase, outcome, reason, nextDisabled) => {
    const { hud, root } = bindHud();
    const mission = createMission([], { x: 200, y: 0, radius: 40 });
    Object.assign(mission, { phase, failureReason: 'Spotted by Guard', elapsed: 62 });
    Object.assign(mission.metrics, { shotsFired: 4, takedowns: 1 });
    hud.update(makeWorld({ mission }), {}, levels);
    const el = id => root.querySelector(`#${id}`);
    expect(el('mission-summary')).toMatchObject({ open: true, dataset: { outcome } });
    expect(el('summary-breakdown-value').textContent).toBe(reason);
    expect(el('summary-time').textContent).toBe('1:02 / 1:30 par');
    expect(el('summary-shots').textContent).toBe('4');
    expect(el('summary-takedowns').textContent).toBe('1');
    expect(el('btn-next-mission').disabled).toBe(nextDisabled);
  });

  it('shows short scenario status lines on the mission badge when they apply', () => {
    const { root, hud } = bindHud();
    const el = id => root.querySelector(`#${id}`);
    const world = makeWorld({
      mission: createMission([{ id: 'intel', type: 'INTEL', label: 'Collect intel', x: 80, y: 0 }], { x: 500, y: 0 }),
    });
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('Collect intel');

    world.player.armed = false;
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('Collect intel');

    world.player.armed = true;
    world.metalDetectors = [{ id: 'gate', x: -8, y: -12, w: 16, h: 24 }];
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('Drop weapon');

    world.metalDetectors = [];
    world.vip = { id: 'vip', x: 40, y: 0, state: 'flee', radius: 16 };
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('VIP fleeing');

    world.vip = { id: 'vip', x: 40, y: 0, state: 'idle', radius: 16 };
    world.mission.phase = 'EXTRACT';
    world.hostages = [{ id: 'h1', x: 10, y: 0, following: true, freed: true, radius: 14 }];
    hud.update(world, {}, levels);
    expect(el('mission-status').textContent).toBe('Escort to extraction');
  });

  it('keeps rendering HUD status when new scenario fields are absent', () => {
    const { root, hud } = bindHud();
    const world = makeWorld({
      mission: createMission([{ id: 'intel', type: 'INTEL', label: 'Collect intel', x: 80, y: 0 }], { x: 500, y: 0 }),
    });
    delete world.hostages;
    delete world.vip;
    delete world.metalDetectors;
    delete world.droppedWeapon;
    delete world.player.armed;
    expect(() => hud.update(world, {}, levels)).not.toThrow();
    expect(root.querySelector('#mission-status').textContent).toBe('Collect intel');
  });
});

describe('touch action dock', () => {
  it.each(['interact', 'fire', 'reload', 'coin', 'peek'])
    ('keeps %s presses from bubbling to playfield input', action => {
      const { buttonEvent } = bindHud();
      for (const type of ['pointerdown', 'touchstart']) {
        const stopPropagation = vi.fn();
        buttonEvent(action, type, { stopPropagation });
        expect(stopPropagation).toHaveBeenCalledOnce();
      }
    });

  it('accepts a secondary touch for reload without firing twice', () => {
    const { buttonEvent, enqueue } = bindHud();
    const action = 'reload';
    const touch = { pointerType: 'touch', pointerId: 7, isPrimary: false, clientX: 50, clientY: 35 };
    buttonEvent(action, 'pointerdown', touch);
    buttonEvent(action, 'pointerup', touch);
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(action);
    buttonEvent(action, 'click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('supports touchstart-only door taps and keyboard activation without duplicating long touches', () => {
    const { root, buttonEvent, enqueue } = bindHud();
    expect(buttonEvent('interact', 'touchstart', { timeStamp: 100 }).defaultPrevented).toBe(true);
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('interact');
    buttonEvent('interact', 'click', { detail: 0, timeStamp: 200 });
    expect(enqueue).toHaveBeenCalledTimes(2);
    buttonEvent('interact', 'click', { pointerType: 'touch', detail: 1, timeStamp: 600 });
    expect(enqueue).toHaveBeenCalledTimes(2);
    root.querySelector('#btn-interact').disabled = true;
    buttonEvent('interact', 'touchstart', { timeStamp: 700 });
    buttonEvent('interact', 'click', { detail: 0, timeStamp: 701 });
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

  it('starts the context action on secondary touch press and keeps keyboard activation', () => {
    const { buttonEvent, enqueue } = bindHud();
    buttonEvent('interact', 'pointerdown', { pointerType: 'touch', isPrimary: false, button: 0 });
    buttonEvent('interact', 'click', { pointerType: 'touch', detail: 1 });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith('interact');
    buttonEvent('interact', 'click', { detail: 0 });
    expect(enqueue).toHaveBeenCalledTimes(2);
  });
});

describe('pause and level select', () => {
  function key(root, code) {
    const event = new Event('keydown', { cancelable: true });
    Object.defineProperty(event, 'code', { value: code });
    root.dispatchEvent(event);
    return event;
  }

  it('pauses with Escape or the pause button and can resume or exit to the lobby', () => {
    const lobby = vi.fn();
    const { root, hud } = bindHud(undefined, { next() {}, replay() {}, lobby });
    hud.showPlay();
    expect(hud.pauseOpen).toBe(false);
    key(root, 'Escape');
    expect(hud.pauseOpen).toBe(true);
    expect(hud.overlayOpen).toBe(true);
    expect(root.querySelector('#pause-menu').hidden).toBe(false);
    key(root, 'Escape');
    expect(hud.pauseOpen).toBe(false);
    root.querySelector('#btn-pause').dispatchEvent(new Event('click'));
    expect(hud.pauseOpen).toBe(true);
    root.querySelector('#btn-pause-resume').dispatchEvent(new Event('click'));
    expect(hud.pauseOpen).toBe(false);
    root.querySelector('#btn-pause').dispatchEvent(new Event('click'));
    root.querySelector('#btn-exit-lobby').dispatchEvent(new Event('click'));
    expect(lobby).toHaveBeenCalledOnce();
    expect(hud.pauseOpen).toBe(false);
  });

  it('opens Load Game as a level list with Field Training, locks, and selectable titles', () => {
    const select = vi.fn();
    const { root, hud } = bindHud(undefined, { next() {}, replay() {}, select });
    const levels = {
      hasSave: true,
      sandbox: false,
      current: { id: 'field-training' },
      options: () => [
        { id: 'field-training', codeName: '00 // FIELD TRAINING (TUTORIAL)', unlocked: true, completed: false },
        { id: 'perimeter-breach', codeName: '01 // LOADING DOCK', unlocked: true, completed: true },
        { id: 'surveillance-wing', codeName: '02 // SURVEILLANCE OFFICES', unlocked: false, completed: false },
      ],
    };
    hud.showLobby(levels);
    const load = root.querySelector('#btn-load-game');
    expect(load.disabled).toBe(false);
    load.dispatchEvent(new Event('click'));
    expect(root.querySelector('#lobby-home').hidden).toBe(true);
    expect(root.querySelector('#lobby-picker').hidden).toBe(false);
    const tiles = root.querySelector('#lobby-level-grid').children;
    expect(tiles).toHaveLength(3);
    expect(tiles[0].disabled).toBe(false);
    expect(tiles[0].children.map(child => child.textContent)).toEqual(['00', 'FIELD TRAINING (TUTORIAL)']);
    expect(tiles[1].children.map(child => child.textContent)).toEqual(['01', 'LOADING DOCK']);
    expect(tiles[2].disabled).toBe(true);
    expect(tiles[2].children[0].textContent).toBe('02');
    expect(tiles[2].children[1].className).toBe('lobby-lock');
    tiles[0].closest = () => tiles[0];
    const unlocked = new Event('click');
    Object.defineProperty(unlocked, 'target', { value: tiles[0] });
    root.querySelector('#lobby-level-grid').dispatchEvent(unlocked);
    expect(select).toHaveBeenCalledExactlyOnceWith('field-training');
    tiles[2].closest = () => tiles[2];
    const locked = new Event('click');
    Object.defineProperty(locked, 'target', { value: tiles[2] });
    root.querySelector('#lobby-level-grid').dispatchEvent(locked);
    expect(select).toHaveBeenCalledTimes(1);
  });
});
