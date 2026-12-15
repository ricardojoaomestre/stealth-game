import { GUARD } from '../config.js';
import { circleAabb, isCirclePathClear } from '../core/math.js';

const clearance = GUARD.radius + 0.1;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clear = (a, b, walls) => isCirclePathClear(a.x, a.y, b.x, b.y, GUARD.radius, walls);

export function guardRoute(start, destination, walls) {
  const goal = { ...destination };
  // A coin can land closer to a wall than a guard can stand.
  for (let pass = 0; pass < walls.length; pass++) {
    let adjusted = false;
    for (const wall of walls) {
      const hit = circleAabb(goal.x, goal.y, clearance, wall);
      if (!hit) continue;
      goal.x += hit.nx * hit.depth;
      goal.y += hit.ny * hit.depth;
      adjusted = true;
    }
    if (!adjusted) break;
  }
  if (clear(start, goal, walls)) return [goal];

  // Connect walkable corners with clear segments, then find the shortest route.
  const nodes = [start, goal];
  for (const wall of walls) {
    for (const x of [wall.x - clearance, wall.x + wall.w + clearance]) {
      for (const y of [wall.y - clearance, wall.y + wall.h + clearance]) {
        if (!walls.some(w => circleAabb(x, y, GUARD.radius, w))) nodes.push({ x, y });
      }
    }
  }

  const cost = nodes.map(() => Infinity);
  const previous = nodes.map(() => -1);
  const open = new Set(nodes.keys());
  cost[0] = 0;
  let closest = 0;
  while (open.size) {
    let current = -1;
    for (const index of open) {
      if (cost[index] < (cost[current] ?? Infinity)) current = index;
    }
    if (current === -1) break;
    if (distance(nodes[current], goal) < distance(nodes[closest], goal)) closest = current;
    if (current === 1) break;
    open.delete(current);
    for (const next of open) {
      const candidate = cost[current] + distance(nodes[current], nodes[next]);
      if (candidate >= cost[next] || !clear(nodes[current], nodes[next], walls)) continue;
      cost[next] = candidate;
      previous[next] = current;
    }
  }

  // If the coin is in a gap too small for a guard, investigate from the nearest reachable waypoint.
  const route = [];
  for (let i = closest; i !== 0; i = previous[i]) route.push(nodes[i]);
  return route.reverse();
}
