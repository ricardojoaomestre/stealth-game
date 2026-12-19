import { createScenario } from '../entities/level.js';
import { LEVELS, getLevel, getNextLevel } from '../entities/levels/index.js';
import { stealthRating } from './missionSystem.js';

export const PROGRESS_KEY = 'stealth.missionProgress.v1';
const RATING_RANK = ['OPERATIVE', 'SHADOW', 'GHOST'];

export function createLevelManager(viewport, { storage } = {}) {
  const progress = new Map();
  try {
    // Accessing localStorage itself can throw when storage is disabled.
    storage ??= globalThis.localStorage;
    const saved = JSON.parse(storage?.getItem(PROGRESS_KEY) ?? 'null');
    for (const { id } of LEVELS) {
      const record = saved?.[id];
      if (record?.completed === true) {
        progress.set(id, {
          completed: true,
          bestRating: RATING_RANK.includes(record.bestRating) ? record.bestRating : null,
        });
      }
    }
  } catch {
    // Missing, malformed, or inaccessible storage must not block play.
  }

  let sandbox = false;
  // Training starts a new save, but older saves and players who skip training
  // can still begin/resume the numbered campaign.
  const unlocked = (level, index) =>
    sandbox || index <= 1 || progress.has(level.id) || progress.has(LEVELS[index - 1].id);
  let current = progress.size === 0 ? LEVELS[0] :
    LEVELS.find((level, index) => index > 0 && unlocked(level, index) && !progress.has(level.id)) ?? LEVELS.at(-1);
  let world = createScenario(viewport, { level: current });

  function start(level) {
    const { suppressed, autoLockEnabled } = world.player;
    world = createScenario(viewport, { level, suppressed, autoLockEnabled });
  }

  function load(id) {
    const level = getLevel(id);
    if (!level || !unlocked(level, LEVELS.indexOf(level))) return false;
    start(level);
    current = level;
    return true;
  }

  return {
    get current() { return current; },
    get world() { return world; },
    get next() { return getNextLevel(current.id); },
    get sandbox() { return sandbox; },
    setSandbox(enabled) { sandbox = enabled; },
    options: () => LEVELS.map((level, index) => ({
      id: level.id,
      codeName: level.codeName,
      unlocked: unlocked(level, index),
      bestRating: progress.get(level.id)?.bestRating ?? null,
      completed: progress.has(level.id),
    })),
    load,
    // An already running sandbox level stays replayable if the toggle is turned off.
    replay() {
      start(current);
      return true;
    },
    advance() {
      const next = getNextLevel(current.id);
      return world.mission.phase === 'COMPLETE' && !!next && load(next.id);
    },
    recordCompletion() {
      if (world.mission.phase !== 'COMPLETE') return;
      const rating = stealthRating(world.mission.metrics);
      const bestRating = progress.get(current.id)?.bestRating;
      if (RATING_RANK.indexOf(bestRating) >= RATING_RANK.indexOf(rating)) return;
      progress.set(current.id, { completed: true, bestRating: rating });
      try {
        storage?.setItem(PROGRESS_KEY, JSON.stringify(Object.fromEntries(progress)));
      } catch {
        // Keep this session's unlocks even if the browser cannot save them.
      }
    },
  };
}
