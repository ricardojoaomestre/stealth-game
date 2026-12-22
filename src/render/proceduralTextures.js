import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function texture(context, color = false) {
  const map = new CanvasTexture(context.canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  if (color) map.colorSpace = SRGBColorSpace;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 2;
  return map;
}

function slate(document, { floor, seed }) {
  const size = 512;
  const canvas = () => {
    const surface = document.createElement('canvas');
    surface.width = surface.height = size;
    return surface.getContext('2d');
  };
  const contexts = [canvas(), canvas(), canvas()];
  const layers = contexts.map(ctx => ctx.createImageData(size, size));
  const base = floor ? [20, 22, 31] : [30, 33, 45]; // #14161f / #1e212d
  const random = seededRandom(seed);
  const broad = Array.from({ length: size }, (_, i) => Math.sin(i * 2 * Math.PI / size));
  const fine = Array.from({ length: size }, (_, i) => Math.sin(i * 16 * Math.PI / size));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const grain = (random() - 0.5) * 1.8;
    // Both scales wrap across the tile. The bump layer uses only smooth relief.
    const mottle = broad[x] * broad[y] * 1.3;
    const relief = fine[(x + y) % size] * fine[y] * (floor ? 0.8 : 1.4);
    for (let channel = 0; channel < 3; channel++) {
      layers[0].data[i + channel] = base[channel] + grain + mottle;
      layers[1].data[i + channel] = 146 + relief + mottle;
      layers[2].data[i + channel] = 247 + grain + mottle + relief;
    }
    for (const layer of layers) layer.data[i + 3] = 255;
  }
  contexts.forEach((ctx, i) => ctx.putImageData(layers[i], 0, 0));

  const [color, bump, roughness] = contexts;
  return {
    map: texture(color, true),
    bumpMap: texture(bump),
    roughnessMap: texture(roughness),
  };
}

export function createProceduralTextures(document) {
  const floor = slate(document, { floor: true, seed: 997 });
  const wall = slate(document, { floor: false, seed: 1217 });
  return { floor, wall };
}

// Halos and light pools share one tiny, single-upload alpha falloff.
export function createGlowTexture(document) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(0.27, '#fffc');
  glow.addColorStop(0.55, '#fff5');
  glow.addColorStop(0.80, '#fff1');
  glow.addColorStop(1, '#fff0');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  // iOS WebGL uploads this canvas as a CanvasTexture with rainbow speckles.
  // The same pixels in a DataTexture stay smooth, and the falloff is radially
  // symmetric so the CanvasTexture/DataTexture flipY difference does not matter.
  const map = new DataTexture(ctx.getImageData(0, 0, 64, 64).data, 64, 64);
  map.needsUpdate = true;
  map.generateMipmaps = false;
  map.minFilter = LinearFilter;
  map.magFilter = LinearFilter;
  return map;
}
