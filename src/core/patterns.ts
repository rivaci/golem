// Patterns made by code: a value from 0 to 1 at any point in space, with features about 1 unit
// apart (a part's pattern scales them to its size). They follow MaterialX's 3D patterns, so that
// they mean the same in other tools: `noise` is its fractal3d, `cells` its worleynoise3d, and
// `stripes` the usual way of drawing marble with it, bands bent by fractal3d.

export type PatternKind = 'noise' | 'cells' | 'stripes';

export const PATTERN_KINDS: readonly PatternKind[] = ['noise', 'cells', 'stripes'];

/** The pattern's value at a point, from 0 to 1. */
export function patternValue(kind: PatternKind, x: number, y: number, z: number): number {
  switch (kind) {
    case 'noise':
      return clamp01(0.5 + NOISE_CONTRAST * fractal(x, y, z));
    case 'cells':
      return clamp01(worley(x, y, z));
    case 'stripes':
      return 0.5 + 0.5 * Math.sin(2 * Math.PI * (y + STRIPE_BEND * fractal(x, y, z)));
  }
}

/** How far fractal noise is spread around the middle: one value in twenty or so reaches 0 or 1. */
const NOISE_CONTRAST = 1.5;
/** How far the bands of `stripes` bend, in bands. */
const STRIPE_BEND = 0.6;

/**
 * Gradient noise: smooth, between about -1 and 1, and 0 at every whole point. Each whole point
 * gets a direction of its own, and the noise between them rises the way they point.
 */
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const fx = x - i;
  const fy = y - j;
  const fz = z - k;
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const di = c & 1;
    const dj = (c >> 1) & 1;
    const dk = (c >> 2) & 1;
    const g = GRADIENTS[hash(i + di, j + dj, k + dk) % GRADIENTS.length];
    const along = g[0] * (fx - di) + g[1] * (fy - dj) + g[2] * (fz - dk);
    sum += (di ? u : 1 - u) * (dj ? v : 1 - v) * (dk ? w : 1 - w) * along;
  }
  return sum;
}

/** Fractal noise, as MaterialX's fractal3d: 4 layers of noise, each twice as fine and half as strong. */
export function fractal(x: number, y: number, z: number): number {
  let sum = 0;
  let total = 0;
  let amplitude = 1;
  let frequency = 1;
  for (let octave = 0; octave < 4; octave++) {
    // Each layer shifted, so that their zeros at whole points do not line up.
    const shift = octave * 17.31;
    sum += amplitude * noise(x * frequency + shift, y * frequency + shift, z * frequency + shift);
    total += amplitude;
    amplitude /= 2;
    frequency *= 2;
  }
  return sum / total;
}

/**
 * The distance to the nearest of points scattered one in each unit cube, as MaterialX's
 * worleynoise3d: 0 at a point, rising to about 1 halfway between them, so that it draws cells.
 */
export function worley(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  let nearest = Infinity;
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      for (let dk = -1; dk <= 1; dk++) {
        const h = hash(i + di, j + dj, k + dk);
        // Where the point sits in its cube, from the bits of the hash.
        const dx = i + di + (h & 1023) / 1023 - x;
        const dy = j + dj + ((h >>> 10) & 1023) / 1023 - y;
        const dz = k + dk + ((h >>> 20) & 1023) / 1023 - z;
        nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
      }
    }
  }
  return Math.sqrt(nearest);
}

// Directions to the middles of a cube's 12 edges: spread evenly enough, and cheap to dot.
const GRADIENTS: readonly [number, number, number][] = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1],
];

/** Eases from 0 to 1 with no jump in slope or curvature at either end, so that noise shows no grid. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** A whole number that looks random, but is always the same for the same three whole numbers. */
function hash(i: number, j: number, k: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}
