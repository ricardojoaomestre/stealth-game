import { BufferGeometry, Color, Float32BufferAttribute, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { radialVisibility } from '../systems/visibilitySystem.js';
import { UNIT } from './tacticalCamera.js';

export const fixtureColor = fixture =>
  fixture.color ?? (Math.round(fixture.x) % 2 ? 0xffe6d0 : 0xe4eaff);

const sameRefs = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const touchesPool = ({ x, y, radius }, wall) =>
  x + radius >= wall.x && x - radius <= wall.x + wall.w &&
  y + radius >= wall.y && y - radius <= wall.y + wall.h;

function poolGeometry(light, walls) {
  const { x, y, radius } = light;
  const edge = radialVisibility(light, walls, radius);
  const { r, g, b } = new Color(fixtureColor(light));
  const positions = [], uvs = [], colors = [], indices = [];
  for (const point of [light, ...edge]) {
    positions.push(point.x * UNIT, 0.01, point.y * UNIT);
    uvs.push(0.5 + (point.x - x) / (radius * 2), 0.5 + (point.y - y) / (radius * 2));
    colors.push(r, g, b);
  }
  // Game +y is +z; reverse the perimeter order so the fan faces world +y.
  for (let i = 0; i < edge.length; i++) indices.push(0, (i + 1) % edge.length + 1, i + 1);
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    .setAttribute('color', new Float32BufferAttribute(colors, 3))
    .setIndex(indices);
}

export function createLightPools3D(root, material) {
  const mesh = new Mesh(undefined, material);
  mesh.name = 'Fixture light pools';
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  root.add(mesh);
  const cache = new Map();
  let active = [], obstacles = [];

  function update(lights, walls, levelChanged) {
    if (levelChanged) {
      for (const { geometry } of cache.values()) geometry.dispose();
      cache.clear();
    }
    const lit = (lights ?? []).filter(light => light.isOn && light.radius > 0);
    const changed = levelChanged || !sameRefs(obstacles, walls);
    if (!changed && sameRefs(active, lit)) return;
    let rebuild = levelChanged || !sameRefs(active, lit);
    const pieces = lit.map(light => {
      const cached = cache.get(light);
      if (cached && !changed && active.includes(light)) return cached.geometry;
      const nearby = walls.filter(wall => touchesPool(light, wall));
      if (cached && sameRefs(cached.nearby, nearby)) return cached.geometry;
      const geometry = poolGeometry(light, nearby);
      cached?.geometry.dispose();
      cache.set(light, { geometry, nearby });
      rebuild = true;
      return geometry;
    });
    active = lit;
    obstacles = [...walls];
    if (!rebuild) return;
    mesh.geometry.dispose();
    mesh.geometry = pieces.length ? mergeGeometries(pieces) : new BufferGeometry();
    mesh.visible = pieces.length > 0;
  }

  return { update };
}
