import { describe, expect, it, vi } from 'vitest';
import { createScenario } from '../entities/level.js';
import { getLevel, getNextLevel, LEVELS } from '../entities/levels/index.js';
import { createLevelManager, PROGRESS_KEY, REACH_KEY } from './levelManager.js';
import { updateMission } from './missionSystem.js';

const viewport = { width: 390, height: 844 };
const [tutorial, first, second, third, fourth] = LEVELS;
const memoryStorage = () => {
  const saved = new Map();
  return {
    getItem: key => saved.get(key),
    setItem: vi.fn((key, value) => saved.set(key, value)),
  };
};
const finish = (manager, metrics = {}) => {
  manager.world.mission.phase = 'COMPLETE';
  Object.assign(manager.world.mission.metrics, metrics);
  manager.recordCompletion();
};

describe('level manager', () => {
  it('unlocks missions in registry order only after successful extraction', () => {
    const storage = memoryStorage();
    const manager = createLevelManager(viewport, { storage });
    expect(getLevel(tutorial.id)).toBe(tutorial);
    expect(getNextLevel(tutorial.id)).toBe(first);
    expect(getNextLevel(first.id)).toBe(second);
    expect(getNextLevel('unknown')).toBeUndefined();
    expect(manager.current).toBe(tutorial);
    expect(manager.world.player.autoLockEnabled).toBe(true);
    expect(manager.hasSave).toBe(false);
    expect(manager.options().map(option => option.unlocked)).toEqual(LEVELS.map((_, index) => index <= 1));
    expect(manager.load(second.id)).toBe(false);
    manager.world.mission.phase = 'COMPROMISED';
    manager.recordCompletion();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(manager.advance()).toBe(false);
    manager.replay();
    finish(manager);
    expect(manager.advance()).toBe(true);
    for (const level of LEVELS.slice(1)) {
      expect(manager.current).toBe(level);
      expect(manager.world.player.ammo).toBe(level.startingAmmo.mag);
      finish(manager);
      if (manager.next) expect(manager.advance()).toBe(true);
    }
    expect(manager.advance()).toBe(false);
    expect(manager.next).toBeUndefined();
  });

  it('saves the best completed rating and resumes the campaign across reloads', () => {
    const storage = memoryStorage();
    let manager = createLevelManager(viewport, { storage });
    expect(manager.load(first.id)).toBe(true);
    finish(manager, { detections: 1 });
    manager.replay();
    finish(manager, { kills: 1 });
    manager.replay();
    finish(manager);
    manager.replay();
    finish(manager, { alarms: 1 });
    expect(storage.setItem.mock.calls.filter(([key]) => key === PROGRESS_KEY)).toHaveLength(3);
    expect(JSON.parse(storage.getItem(PROGRESS_KEY))).toEqual({ [first.id]: { completed: true, bestRating: 'GHOST' } });
    manager = createLevelManager(viewport, { storage });
    expect(manager.current).toBe(second);
    expect(manager.options()[1]).toMatchObject({ completed: true, bestRating: 'GHOST' });
    expect(manager.options()[3].unlocked).toBe(false);
  });

  it('resumes pre-training saves at the next numbered mission', () => {
    const saved = Object.fromEntries([first, second, third].map(({ id }) => [id, { completed: true }]));
    const manager = createLevelManager(viewport, { storage: { getItem: () => JSON.stringify(saved) } });
    expect(manager.current).toBe(fourth);
    expect(manager.options()[0]).toMatchObject({ unlocked: true, completed: false });
  });

  it('lets sandbox loads and replays work without completing or unlocking missions', () => {
    const storage = memoryStorage();
    const manager = createLevelManager(viewport, { storage });
    manager.setSandbox(true);
    expect(manager.options().every(option => option.unlocked)).toBe(true);
    expect(manager.load(third.id)).toBe(true);
    manager.setSandbox(false);
    expect(manager.load(second.id)).toBe(false);
    expect(manager.replay()).toBe(true);
    expect(manager.current).toBe(third);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(createLevelManager(viewport, { storage }).current).toBe(tutorial);
  });

  it('continues to unlock missions with corrupt or unavailable storage', () => {
    const blocked = () => { throw new Error('Storage unavailable'); };
    for (const getItem of [blocked, () => '{bad json']) {
      const manager = createLevelManager(viewport, { storage: { getItem, setItem: blocked } });
      expect(manager.current).toBe(tutorial);
      finish(manager);
      expect(manager.advance()).toBe(true);
    }
  });

  it('rebuilds transient state on switching and replay while preserving control settings', () => {
    const manager = createLevelManager(viewport, { storage: memoryStorage() });
    const foundry = getLevel('black-site-reactor');
    manager.setSandbox(true);
    manager.load(foundry.id);
    const dirty = manager.world;
    dirty.bullets.push({});
    dirty.coins.push({});
    dirty.ripples.push({});
    dirty.bodies.push({});
    dirty.camera.trauma = 1;
    dirty.camera.x += 32;
    dirty.security.level = 2;
    dirty.security.cameras[0].sweepTime = 0.9;
    dirty.security.cameras[0].disabled = true;
    dirty.security.panels[0].sabotaged = true;
    dirty.guards[0].state = 'ALERT';
    dirty.player.keycards.add('CYAN');
    dirty.doors[0].isOpen = true;
    dirty.guards[0].waypoints[0].wait = -1;
    dirty.aimTarget = dirty.cqcCandidate = dirty.guards[0];
    Object.assign(dirty.player, { ammo: 0, suppressed: false, autoLockEnabled: true });
    const gated = dirty.doors.find(door => door.opensAfter);
    gated.locked = false;
    expect(dirty.doors.some(door => door.opensAfter && door.locked)).toBe(true);
    manager.replay();
    expect(manager.world).not.toBe(dirty);
    expect(manager.world).toEqual(createScenario(viewport, { level: foundry, suppressed: false, autoLockEnabled: true }));
    expect(manager.world.doors.some(door => door.opensAfter && door.locked)).toBe(true);
    expect(manager.world.guards[0].waypoints).toEqual(foundry.guards[0].waypoints);
    expect(manager.load(first.id)).toBe(true);
    expect(manager.world).toEqual(createScenario(viewport, { level: first, suppressed: false, autoLockEnabled: true }));
  });

  it('starts a new campaign, skips training, and loads the furthest reached level', () => {
    const storage = memoryStorage();
    const manager = createLevelManager(viewport, { storage });
    expect(manager.startNew({ skipTutorial: true })).toBe(true);
    expect(manager.current).toBe(first);
    expect(manager.reached).toBe(first);
    expect(storage.getItem(REACH_KEY)).toBe('1');
    finish(manager);
    expect(manager.advance()).toBe(true);
    expect(manager.current).toBe(second);
    manager.startNew();
    expect(manager.current).toBe(tutorial);
    expect(manager.loadReached()).toBe(true);
    expect(manager.current).toBe(tutorial);
    manager.startNew({ skipTutorial: true });
    finish(manager);
    expect(manager.advance()).toBe(true);
    expect(manager.reached).toBe(second);
    const resumed = createLevelManager(viewport, { storage });
    expect(resumed.hasSave).toBe(true);
    expect(resumed.loadReached()).toBe(true);
    expect(resumed.current).toBe(second);
  });

  it('skips only Field Training and keeps later missions locked until they unlock', () => {
    const manager = createLevelManager(viewport, { storage: memoryStorage() });
    expect(manager.skipTutorial()).toBe(true);
    expect(manager.current).toBe(first);
    expect(manager.skipTutorial()).toBe(false);
    expect(manager.load(second.id)).toBe(false);
  });
});
