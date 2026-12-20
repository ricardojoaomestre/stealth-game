import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

export function seededRandom(seed) {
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
  map.anisotropy = 4;
  return map;
}

function slate(document, { floor, seed }) {
  const size = 256;
  const canvas = () => {
    const surface = document.createElement('canvas');
    surface.width = surface.height = size;
    return surface.getContext('2d');
  };
  const contexts = [canvas(), canvas(), canvas()];
  const layers = contexts.map(ctx => ctx.createImageData(size, size));
  const base = floor ? [20, 22, 31] : [30, 33, 45]; // #14161f / #1e212d
  const random = seededRandom(seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const grain = (random() - 0.5) * 4;
    // Periodic color drift keeps the matte floor seamless when tiled.
    const mottle = Math.sin(x * Math.PI / 64) * Math.sin(y * Math.PI / 128) * 1.4;
    for (let channel = 0; channel < 3; channel++) {
      layers[0].data[i + channel] = base[channel] + grain + mottle;
      layers[1].data[i + channel] = 146 + grain * (floor ? 1.2 : 2);
      layers[2].data[i + channel] = 247 + grain * 2 + mottle;
    }
    for (const layer of layers) layer.data[i + 3] = 255;
  }
  contexts.forEach((ctx, i) => ctx.putImageData(layers[i], 0, 0));

  const [color, bump, roughness] = contexts;
  for (let i = 0; i < (floor ? 840 : 1050); i++) {
    const x = Math.floor(random() * size), y = Math.floor(random() * size);
    const r = 0.25 + random() ** 2 * (floor ? 0.9 : 2.5);
    for (const [ctx, fill, offset] of [
      [color, 'rgba(0,0,0,0.28)', 0],
      [bump, floor ? '#707070' : '#414141', 0],
      [roughness, '#dedede', 0],
      [color, floor ? 'rgba(180,188,216,0.09)' : 'rgba(172,183,216,0.24)', 0.85],
      [bump, '#b8b8b8', 0.85],
    ]) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(x + offset, y + offset, r * (offset ? 0.76 : 1), r * 0.67, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return { map: texture(color, true), bumpMap: texture(bump), roughnessMap: texture(roughness) };
}

export function createProceduralTextures(document) {
  const floor = slate(document, { floor: true, seed: 997 });
  const wall = slate(document, { floor: false, seed: 1217 });
  return { floor, wall };
}
