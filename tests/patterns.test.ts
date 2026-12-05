import { describe, expect, it } from 'vitest';
import { fractal, noise, patternValue, PATTERN_KINDS, worley } from '../src/core/patterns';

/** Points spread over a 20-unit cube, the same every run. */
function points(count: number): [number, number, number][] {
  let seed = 7;
  const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 20 - 10;
  return Array.from({ length: count }, () => [next(), next(), next()]);
}

describe('noise', () => {
  it('is 0 at every whole point, and between -1 and 1 elsewhere', () => {
    expect(noise(3, -2, 5)).toBe(0);
    for (const [x, y, z] of points(2000)) expect(Math.abs(noise(x, y, z))).toBeLessThanOrEqual(1);
  });

  it('changes smoothly', () => {
    for (const [x, y, z] of points(500)) expect(Math.abs(noise(x + 0.001, y, z) - noise(x, y, z))).toBeLessThan(0.01);
  });
});

describe('fractal', () => {
  it('stays between -1 and 1, and changes smoothly', () => {
    for (const [x, y, z] of points(1000)) {
      expect(Math.abs(fractal(x, y, z))).toBeLessThanOrEqual(1);
      expect(Math.abs(fractal(x + 0.001, y, z) - fractal(x, y, z))).toBeLessThan(0.02);
    }
  });
});

describe('worley', () => {
  it('measures the distance to the nearest point: never negative, rarely beyond 1', () => {
    const values = points(2000).map(([x, y, z]) => worley(x, y, z));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(values.filter((d) => d > 1).length).toBeLessThan(20);
  });

  it('changes no faster than the distance itself', () => {
    for (const [x, y, z] of points(500)) expect(Math.abs(worley(x + 0.01, y, z) - worley(x, y, z))).toBeLessThanOrEqual(0.01 + 1e-9);
  });
});

describe('patternValue', () => {
  for (const kind of PATTERN_KINDS) {
    it(`draws ${kind} from 0 to 1, the same every time, using most of the range`, () => {
      const values = points(3000).map(([x, y, z]) => patternValue(kind, x, y, z));
      for (const t of values) expect(t >= 0 && t <= 1).toBe(true);
      expect(values.filter((t) => t < 0.25).length).toBeGreaterThan(150);
      expect(values.filter((t) => t > 0.75).length).toBeGreaterThan(150);
      expect(patternValue(kind, 1.234, -5.6, 7.8)).toBe(patternValue(kind, 1.234, -5.6, 7.8));
    });
  }

  it('draws stripes as bands across Y', () => {
    let alongY = 0;
    let alongX = 0;
    for (const [x, y, z] of points(2000)) {
      alongY += Math.abs(patternValue('stripes', x, y + 0.05, z) - patternValue('stripes', x, y, z));
      alongX += Math.abs(patternValue('stripes', x + 0.05, y, z) - patternValue('stripes', x, y, z));
    }
    expect(alongY).toBeGreaterThan(2 * alongX);
  });
});
