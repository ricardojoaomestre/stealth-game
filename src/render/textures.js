import { CanvasTexture, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

// Repeating industrial surfaces drawn on offscreen canvases. Every factory returns
// { map, roughnessMap, bumpMap }, ready to spread into a MeshStandardMaterial.
// Roughness maps are absolute (white = matte), so set material.roughness to 1.
// Bump maps are mid-grey at rest: darker is recessed, lighter is raised.
// Everything wraps toroidally: noise is periodic and shapes are drawn across edges.

const ANISOTROPY = 2;
const FLOOR_ROUGHNESS = [165, 235];
const SCUFF_COLOR = [24, 27, 32];

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const rgb = (r, g, b, a = 1) => `rgba(${r}, ${g}, ${b}, ${a})`;
const grey = (value, alpha = 1) => rgb(value, value, value, alpha);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smoothstep = (from, to, value) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

function createContext(document, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function createSurface(document, size, base) {
  const layer = fill => {
    const context = createContext(document, size, size);
    context.fillStyle = fill;
    context.fillRect(0, 0, size, size);
    return context;
  };
  return {
    size,
    color: layer(rgb(...base.color)),
    rough: layer(grey(base.rough)),
    bump: layer(grey(128)),
  };
}

// Value noise in about [-1, 1] that repeats exactly across the tile.
function periodicNoise(size, cellsX, cellsY, random) {
  const grid = Array.from({ length: cellsX * cellsY }, () => random() * 2 - 1);
  const at = (x, y) => grid[(y % cellsY) * cellsX + (x % cellsX)];
  return (x, y) => {
    const gx = x * cellsX / size;
    const gy = y * cellsY / size;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const tx = smoothstep(0, 1, gx - x0);
    const ty = smoothstep(0, 1, gy - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return top + (bottom - top) * ty;
  };
}

function fractalNoise(size, cells, random) {
  const octaves = [1, 2, 4, 8].map(scale => periodicNoise(size, cells * scale, cells * scale, random));
  return (x, y) => (
    octaves[0](x, y) * 8 + octaves[1](x, y) * 4 + octaves[2](x, y) * 2 + octaves[3](x, y)
  ) / 15;
}

// Runs edit(x, y, pixels) over every pixel of all three layers.
function shade(surface, edit) {
  const { size } = surface;
  const images = {};
  for (const name of ['color', 'rough', 'bump']) {
    images[name] = surface[name].getImageData(0, 0, size, size);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) edit(x, y, images, (y * size + x) * 4);
  }
  for (const [name, image] of Object.entries(images)) surface[name].putImageData(image, 0, 0);
}

function add(image, i, amount) {
  for (let channel = 0; channel < 3; channel++) {
    image.data[i + channel] = clamp(image.data[i + channel] + amount, 0, 255);
  }
}

// Per-pixel micro-grain plus fine mottling. Kept low in contrast: large,
// distinctive features are what make a repeating tile look blotchy.
function grain(surface, random, amount) {
  const mottle = fractalNoise(surface.size, 16, random);
  shade(surface, (x, y, images, i) => {
    const fine = random() - 0.5;
    const broad = mottle(x, y);
    for (const name of ['color', 'rough', 'bump']) {
      add(images[name], i, fine * amount[name][0] + broad * amount[name][1]);
    }
  });
}

// Draws on all nine neighbouring tiles so a shape continues across edges.
function wrapped(context, size, draw) {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      context.save();
      context.translate(dx, dy);
      draw(context);
      context.restore();
    }
  }
}

function rect({ size }, context, style, x, y, width, height) {
  wrapped(context, size, ctx => {
    ctx.fillStyle = style;
    ctx.fillRect(x, y, width, height);
  });
}

function disc({ size }, context, style, x, y, radius) {
  wrapped(context, size, ctx => {
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  });
}

// Thin, nearly parallel hairlines.
function microScratches(surface, random, { count, angle, spread, length, alpha }) {
  const { size } = surface;
  for (let n = 0; n < count; n++) {
    const x = random() * size;
    const y = random() * size;
    const heading = angle + (random() - 0.5) * spread;
    const reach = length[0] + random() * (length[1] - length[0]);
    const ex = x + Math.cos(heading) * reach;
    const ey = y + Math.sin(heading) * reach;
    const strength = alpha * (0.4 + random() * 0.6);
    const width = 0.5 + random() * 0.4;
    for (const [context, style] of [
      [surface.color, rgb(160, 166, 178, strength)],
      [surface.rough, grey(150, strength * 2)],
      [surface.bump, grey(100, strength * 2)],
    ]) {
      wrapped(context, size, ctx => {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      });
    }
  }
}

/**
 * Cuts recessed seams into a surface. `columns` may be 0 for horizontal lines only.
 * `stagger` shifts alternate rows, as a fraction of a panel (needs an even row count).
 * `wrapOffset` moves the whole layout so no seam has to sit on the tile boundary;
 * anything pushed past one edge continues on the opposite one.
 */
function createSeamlessBrickOrPanel(surface, {
  columns = 0, rows, stagger = 0, wrapOffset = { x: 0, y: 0 }, rivetSpacing = 0,
}) {
  const { size, color, rough, bump } = surface;
  const panelWidth = columns ? size / columns : size;
  const panelHeight = size / rows;
  const wrap = value => ((value % size) + size) % size;

  // A groove centred on (x, y): soft shoulder, dark cut and a lit lower lip.
  const groove = (x, y, length, vertical) => {
    const line = (context, style, offset, width) => (vertical
      ? rect(surface, context, style, x + offset, y, width, length)
      : rect(surface, context, style, x, y + offset, length, width));
    line(color, rgb(8, 10, 14, 0.8), -1.5, 3);
    line(color, rgb(140, 150, 172, 0.12), 1.5, 1);
    line(rough, grey(232, 0.7), -1.5, 3);
    line(bump, grey(104), -3, 6);
    line(bump, grey(68), -1.5, 3);
    line(bump, grey(146), 3, 1);
  };

  for (let row = 0; row < rows; row++) {
    const y = wrap(row * panelHeight + wrapOffset.y);
    if (columns) {
      for (let column = 0; column < columns; column++) {
        const x = wrap((column + (row % 2) * stagger) * panelWidth + wrapOffset.x);
        groove(x, y, panelHeight, true);
      }
    }
    groove(0, y, size, false);

    if (!rivetSpacing) continue;
    for (let x = wrapOffset.x; x < size + wrapOffset.x; x += rivetSpacing) {
      for (const offset of [-11, 11]) {
        const cx = wrap(x);
        const cy = wrap(y + offset);
        disc(surface, color, rgb(4, 5, 8, 0.6), cx + 0.8, cy + 1.2, 3);
        disc(surface, color, rgb(94, 104, 126, 0.65), cx, cy, 2.4);
        disc(surface, rough, grey(140), cx, cy, 2.4);
        disc(surface, bump, grey(168), cx, cy, 3);
        disc(surface, bump, grey(196), cx - 0.3, cy - 0.3, 1.8);
      }
    }
  }
}

function toTextures(surface) {
  const texture = context => {
    const map = new CanvasTexture(context.canvas);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.minFilter = LinearMipmapLinearFilter;
    map.anisotropy = ANISOTROPY;
    return map;
  };
  const map = texture(surface.color);
  map.colorSpace = SRGBColorSpace; // Data maps stay linear.
  return { map, roughnessMap: texture(surface.rough), bumpMap: texture(surface.bump) };
}

/** 512x512 matte concrete tiles with seams, hairline scratches and soft wear. */
export function createFloorTexture(document = globalThis.document) {
  const size = 512;
  const random = seededRandom(2203);
  const surface = createSurface(document, size, { color: [35, 37, 43], rough: 214 });

  // Worn areas are a little smoother and lighter, without distinct outlines.
  const wear = fractalNoise(size, 12, random);
  shade(surface, (x, y, images, i) => {
    const worn = smoothstep(-0.05, 0.55, wear(x, y));
    add(images.rough, i, -12 * worn);
    add(images.color, i, 2 * worn);
  });

  for (const [angle, count] of [[0.35, 150], [1.9, 60]]) {
    microScratches(surface, random, { count, angle, spread: 0.3, length: [6, 26], alpha: 0.13 });
  }
  createSeamlessBrickOrPanel(surface, { columns: 2, rows: 2, wrapOffset: { x: 128, y: 128 } });
  grain(surface, random, { color: [9, 3], rough: [12, 6], bump: [12, 5] });

  // Last step, so no stroke or grain can leave the safe range.
  const [min, max] = FLOOR_ROUGHNESS;
  shade(surface, (x, y, { rough }, i) => {
    for (let channel = 0; channel < 3; channel++) {
      rough.data[i + channel] = clamp(rough.data[i + channel], min, max);
    }
  });
  return toTextures(surface);
}

/**
 * 512x512 slate painted panels with rivets and grime gathering toward the bottom.
 * The canvas bottom is the wall base. Fit one vertical repeat to the wall height.
 * Grime peaks low on the wall and eases out across the wrap, so a faint tail
 * reaches the top of the next tile.
 */
export function createWallTexture(document = globalThis.document) {
  const size = 512;
  const random = seededRandom(3301);
  const surface = createSurface(document, size, { color: [42, 48, 60], rough: 190 });

  microScratches(surface, random, { count: 90, angle: Math.PI / 2, spread: 0.12, length: [8, 30], alpha: 0.08 });
  createSeamlessBrickOrPanel(surface, { rows: 4, wrapOffset: { x: 32, y: 64 }, rivetSpacing: 64 });

  const streaks = periodicNoise(size, 96, 4, random);
  const ragged = fractalNoise(size, 8, random);
  // Periodic in v: rises over 0.2..0.85 and falls over 0.85..1.1, wrapping to the top.
  const profile = v => smoothstep(0.2, 0.85, v) * (1 - smoothstep(0.85, 1.1, v));
  shade(surface, (x, y, images, i) => {
    const v = y / size;
    const rise = profile(v) + profile(v + 1);
    const grime = clamp(rise * (0.85 + 0.12 * streaks(x, y) + 0.1 * ragged(x, y)), 0, 1);
    for (let channel = 0; channel < 3; channel++) {
      images.color.data[i + channel] *= 1 - 0.3 * grime;
    }
    add(images.rough, i, 22 * grime);
  });

  grain(surface, random, { color: [7, 2.5], rough: [12, 5], bump: [8, 3] });
  return toTextures(surface);
}

/** 256x256 brushed metal/polymer crate face with a soft bevel and worn corners. */
export function createCrateTexture(document = globalThis.document) {
  const size = 256;
  const rim = 14;
  const random = seededRandom(4409);
  const surface = createSurface(document, size, { color: [46, 49, 55], rough: 158 });

  microScratches(surface, random, { count: 700, angle: 0, spread: 0.03, length: [14, 80], alpha: 0.1 });

  const chips = fractalNoise(size, 24, random);
  shade(surface, (x, y, images, i) => {
    const left = x + 0.5;
    const top = y + 0.5;
    const right = size - left;
    const bottom = size - top;
    const nearest = Math.min(left, right, top, bottom);

    // Light falls from the top-left; the ramp has no outline stroke.
    const bevel = 1 - smoothstep(rim * 0.4, rim, nearest);
    const light = nearest === top ? 18 : nearest === left ? 10 : nearest === right ? -10 : -16;
    // Fades out at the very edge so opposite sides meet at the same tone.
    add(images.color, i, light * bevel * smoothstep(0, 5, nearest));
    add(images.bump, i, -52 * (1 - smoothstep(0, rim, nearest)));

    // Chipped paint: noise, strongest at the four corners and along the rim.
    const corner = 1 - smoothstep(8, 52, Math.hypot(Math.min(left, right), Math.min(top, bottom)));
    const edge = 1 - smoothstep(2, rim, nearest);
    const chip = smoothstep(0.15, 0.3, chips(x, y) + 0.55 * corner * (0.4 + 0.6 * edge) - 0.3) * corner;
    // Scuffs blend toward a dark, matte tone instead of exposing bright metal.
    SCUFF_COLOR.forEach((target, channel) => {
      const value = images.color.data[i + channel];
      images.color.data[i + channel] = value + (Math.min(value, target) - value) * chip;
    });
    add(images.rough, i, 22 * chip);
    add(images.bump, i, -16 * chip);
  });

  grain(surface, random, { color: [6, 3], rough: [10, 8], bump: [6, 3] });
  return toTextures(surface);
}

/**
 * Inspection only: lays each set's maps out 2x2 tiled with labels and borders.
 * Draws onto its own canvas and never modifies the textures.
 */
export function debugSheet(sets, document = globalThis.document) {
  const cell = 512;
  const gap = 8;
  const entries = Object.entries(sets);
  const columns = ['map', 'roughnessMap', 'bumpMap'];
  const context = createContext(
    document,
    columns.length * (cell + gap) - gap,
    entries.length * (cell + gap) - gap,
  );
  context.font = '16px monospace';
  entries.forEach(([name, set], row) => {
    columns.forEach((key, column) => {
      const left = column * (cell + gap);
      const top = row * (cell + gap);
      for (const x of [0, cell / 2]) {
        for (const y of [0, cell / 2]) {
          context.drawImage(set[key].image, left + x, top + y, cell / 2, cell / 2);
        }
      }
      context.strokeStyle = '#f0f';
      context.strokeRect(left + 0.5, top + 0.5, cell - 1, cell - 1);
      context.fillStyle = '#f0f';
      context.fillText(`${name} ${key}`, left + 8, top + 20);
    });
  });
  return context.canvas;
}
