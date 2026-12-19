import level1 from './level1.js';
import level2 from './level2.js';
import level3 from './level3.js';

// Native ES modules use an explicit manifest; array order is campaign order.
export const LEVELS = [level1, level2, level3];

export const getLevel = id => LEVELS.find(level => level.id === id);
export function getNextLevel(id) {
  const index = LEVELS.findIndex(level => level.id === id);
  return index < 0 ? undefined : LEVELS[index + 1];
}
