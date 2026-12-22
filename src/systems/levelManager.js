import { createScenario } from '../entities/level.js';
import { LEVELS, getLevel, getNextLevel } from '../entities/levels/index.js';
import { stealthRating } from './missionSystem.js';

export const PROGRESS_KEY = 'stealth.missionProgress.v1';
export const REACH_KEY = 'stealth.campaignReach.v1';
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

  const derivedReach = () => {
    if (progress.size === 0) return 0;
    let furthest = 0;
    LEVELS.forEach((level, index) => {
      if (progress.has(level.id)) furthest = Math.max(furthest, Math.min(index + 1, LEVELS.length - 1));
    });
    return furthest;
  };

  let reached = derivedReach();
  try {
    const savedReach = Number.parseInt(storage?.getItem(REACH_KEY) ?? '', 10);
    if (Number.isInteger(savedReach) && savedReach >= 0 && savedReach < LEVELS.length) {
      reached = Math.max(reached, savedReach);
    }
  } catch {
    // Reach is optional; completed missions still imply how far the player got.
  }

  let sandbox = false;
  // Training starts a new save, but older saves and players who skip training
  // can still begin/resume the numbered campaign.
  const unlocked = (level, index) =>
    sandbox || index <= 1 || progress.has(level.id) || progress.has(LEVELS[index - 1].id);
  let current = progress.size === 0 ? LEVELS[0] :
    LEVELS.find((level, index) => index > 0 && unlocked(level, index) && !progress.has(level.id)) ?? LEVELS.at(-1);
  let world = createScenario(viewport, { level: current });
  let started = progress.size > 0 || reached > 0;

  function persistReach() {
    try {
      storage?.setItem(REACH_KEY, String(reached));
    } catch {
      // Keep this session's reach even if the browser cannot save it.
    }
  }

  function markReached(level) {
    const index = LEVELS.indexOf(level);
    if (index < 0) return;
    started = true;
    if (index > reached) {
      reached = index;
      persistReach();
    } else if (index === 0 && reached === 0) {
      persistReach();
    }
  }

  function start(level) {
    const { suppressed, autoLockEnabled } = world.player;
    world = createScenario(viewport, { level, suppressed, autoLockEnabled });
  }

  function load(id) {
    const level = getLevel(id);
    const index = LEVELS.indexOf(level);
    if (!level || !unlocked(level, index)) return false;
    start(level);
    current = level;
    const campaignUnlocked = index <= 1 || progress.has(level.id) || (index > 0 && progress.has(LEVELS[index - 1].id));
    if (campaignUnlocked) markReached(level);
    return true;
  }

  return {
    get current() { return current; },
    get world() { return world; },
    get next() { return getNextLevel(current.id); },
    get sandbox() { return sandbox; },
    get reached() { return LEVELS[reached]; },
    get hasSave() { return started || progress.size > 0; },
    setSandbox(enabled) { sandbox = enabled; },
    options: () => LEVELS.map((level, index) => ({
      id: level.id,
      codeName: level.codeName,
      unlocked: unlocked(level, index),
      bestRating: progress.get(level.id)?.bestRating ?? null,
      completed: progress.has(level.id),
    })),
    load,
    startNew({ skipTutorial = false } = {}) {
      reached = skipTutorial ? 1 : 0;
      started = true;
      persistReach();
      return load(LEVELS[reached].id);
    },
    loadReached() {
      return load(LEVELS[reached].id);
    },
    skipTutorial() {
      if (current !== LEVELS[0]) return false;
      return load(LEVELS[1].id);
    },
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
      if (RATING_RANK.indexOf(bestRating) >= RATING_RANK.indexOf(rating)) {
        const next = getNextLevel(current.id);
        if (next) markReached(next);
        return;
      }
      progress.set(current.id, { completed: true, bestRating: rating });
      const next = getNextLevel(current.id);
      if (next) markReached(next);
      try {
        storage?.setItem(PROGRESS_KEY, JSON.stringify(Object.fromEntries(progress)));
      } catch {
        // Keep this session's unlocks even if the browser cannot save them.
      }
    },
  };
}
