const THICKNESS = 24;

export function perimeter({ x, y, w, h }) {
  const t = THICKNESS;
  return [
    { x: x - t, y: y - t, w: w + 2 * t, h: t },
    { x: x - t, y: y + h, w: w + 2 * t, h: t },
    { x: x - t, y, w: t, h },
    { x: x + w, y, w: t, h },
  ];
}

export function verticalWall(x, start, end, gaps) {
  const spans = [];
  for (const [top, bottom] of gaps) {
    spans.push({ x, y: start, w: THICKNESS, h: top - start });
    start = bottom;
  }
  spans.push({ x, y: start, w: THICKNESS, h: end - start });
  return spans;
}

export function verticalDoor(id, x, [top, bottom], options) {
  return { id, x, y: top, w: THICKNESS, h: bottom - top, hinge: 'top', ...options };
}

export const waypoint = ([x, y, wait = 0]) => ({ x, y, wait });
export function patrol(visionRange, points, extra = {}) {
  return { ...waypoint(points[0]), visionRange, waypoints: points.map(waypoint), ...extra };
}
