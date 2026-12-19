import { describe, expect, it, vi } from 'vitest';
import { createScenario } from '../entities/level.js';
import { getLevel, getNextLevel, LEVELS } from '../entities/levels/index.js';
import { createLevelManager, PROGRESS_KEY } from './levelManager.js';
import { updateMission } from './missionSystem.js';

const viewport = { width: 390, height: 844 };
const [first, second, third] = LEVELS;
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
    expect(getLevel(first.id)).toBe(first);
    expect(getNextLevel(first.id)).toBe(second);
    expect(getNextLevel('unknown')).toBeUndefined();
    expect(manager.current).toBe(first);
    expect(manager.world.player.autoLockEnabled).toBe(false);
    expect(manager.options().map(option => option.unlocked)).toEqual([true, false, false]);
    expect(manager.load(second.id)).toBe(false);
    manager.world.mission.phase = 'COMPROMISED';
    manager.recordCompletion();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(manager.advance()).toBe(false);
    manager.replay();
    finish(manager);
    expect(manager.advance()).toBe(true);
    expect(manager.current).toBe(second);
    expect(manager.world.player).toMatchObject({ ammo: 4, reserve: 0 });
    finish(manager);
    expect(manager.advance()).toBe(true);
    finish(manager);
    expect(manager.advance()).toBe(false);
    expect(manager.next).toBeUndefined();
  });

  it('saves the best completed rating and resumes the campaign across reloads', () => {
    const storage = memoryStorage();
    let manager = createLevelManager(viewport, { storage });
    finish(manager, { detections: 1 });
    manager.replay();
    finish(manager, { kills: 1 });
    manager.replay();
    finish(manager);
    manager.replay();
    finish(manager, { alarms: 1 });
    expect(storage.setItem).toHaveBeenCalledTimes(3);
    expect(JSON.parse(storage.getItem(PROGRESS_KEY))).toEqual({ [first.id]: { completed: true, bestRating: 'GHOST' } });
    manager = createLevelManager(viewport, { storage });
    expect(manager.current).toBe(second);
    expect(manager.options()[0]).toMatchObject({ completed: true, bestRating: 'GHOST' });
    expect(manager.options()[2].unlocked).toBe(false);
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
    expect(createLevelManager(viewport, { storage }).current).toBe(first);
  });

  it('continues to unlock missions with corrupt or unavailable storage', () => {
    const blocked = () => { throw new Error('Storage unavailable'); };
    for (const getItem of [blocked, () => '{bad json']) {
      const manager = createLevelManager(viewport, { storage: { getItem, setItem: blocked } });
      expect(manager.current).toBe(first);
      finish(manager);
      expect(manager.advance()).toBe(true);
    }
  });

  it('rebuilds transient state on switching and replay while preserving control settings', () => {
    const manager = createLevelManager(viewport, { storage: memoryStorage() });
    manager.setSandbox(true);
    manager.load(third.id);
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
    dirty.guards[0].waypoints[0].wait = -1;
    dirty.aimTarget = dirty.cqcCandidate = dirty.guards[0];
    const terminal = dirty.mission.objectives[0];
    Object.assign(dirty.player, { x: terminal.x, y: terminal.y, ammo: 0, suppressed: false, autoLockEnabled: true });
    updateMission(dirty, terminal.holdTime);
    expect(dirty.walls.some(wall => wall.opensAfter)).toBe(false);
    manager.replay();
    expect(manager.world).not.toBe(dirty);
    expect(manager.world).toEqual(createScenario(viewport, { level: third, suppressed: false, autoLockEnabled: true }));
    expect(manager.world.walls.some(wall => wall.opensAfter)).toBe(true);
    expect(manager.world.guards[0].waypoints[0].wait).toBeGreaterThan(0);
    expect(manager.load(first.id)).toBe(true);
    expect(manager.world).toEqual(createScenario(viewport, { level: first, suppressed: false, autoLockEnabled: true }));
  });
});
