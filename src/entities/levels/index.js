import tutorial from './tutorial.js';
import level1 from './level1.js';
import level2 from './level2.js';
import level3 from './level3.js';
import level4 from './level4.js';
import level5 from './level5.js';
import level6 from './level6.js';
import level7 from './level7.js';
import level8 from './level8.js';
import level9 from './level9.js';
import level10 from './level10.js';

// Native ES modules use an explicit manifest; array order is campaign order.
export const LEVELS = [tutorial, level1, level2, level3, level4, level5, level6, level7, level8, level9, level10];

export const getLevel = id => LEVELS.find(level => level.id === id);
export function getNextLevel(id) {
  const index = LEVELS.findIndex(level => level.id === id);
  return index < 0 ? undefined : LEVELS[index + 1];
}
