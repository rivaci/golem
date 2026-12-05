import { describe, expect, it } from 'vitest';
import { sdBox, sdCapsule, sdEllipsoid, sdSphere, sdTorus, smoothMax, smoothMin, smoothMinMix } from '../src/core/sdf';
import type { Vec3 } from '../src/core/vec3';

describe('sdSphere', () => {
  it('is negative inside, zero on the surface and positive outside', () => {
    expect(sdSphere(0, 0, 0, [0, 0, 0], 1)).toBe(-1);
    expect(sdSphere(1, 0, 0, [0, 0, 0], 1)).toBe(0);
    expect(sdSphere(0, 3, 0, [0, 0, 0], 1)).toBe(2);
  });

  it('is measured from the center', () => {
    expect(sdSphere(2, 2, 3, [2, 2, 2], 0.5)).toBeCloseTo(0.5);
  });
});

/**
 * A capsule is every sphere swept from one end to the other, its radius changing evenly on the
 * way, so the distance to it is the smallest distance to one of those spheres. Sampled finely,
 * this gives the distance by a route that owes nothing to how sdCapsule computes it.
 */
function sweptDistance(p: Vec3, a: Vec3, b: Vec3, ra: number, rb: number): number {
  const steps = 10000;
  let best = Infinity;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const center = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    best = Math.min(best, Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]) - (ra + (rb - ra) * t));
  }
  return best;
}

describe('sdCapsule', () => {
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [0, 2, 0];

  it('is measured from the segment, not only from its ends', () => {
    expect(sdCapsule(1, 1, 0, a, b, 0.5, 0.5)).toBeCloseTo(0.5);
    expect(sdCapsule(0, 1, 0, a, b, 0.5, 0.5)).toBeCloseTo(-0.5);
  });

  it('is rounded beyond both ends', () => {
    expect(sdCapsule(0, 3, 0, a, b, 0.5, 0.5)).toBeCloseTo(0.5);
    expect(sdCapsule(0, -1, 0, a, b, 0.5, 0.5)).toBeCloseTo(0.5);
  });

  it('takes the radius of each end beyond that end', () => {
    expect(sdCapsule(0, -1, 0, a, b, 0.5, 0.2)).toBeCloseTo(0.5);
    expect(sdCapsule(0, 3, 0, a, b, 0.5, 0.2)).toBeCloseTo(0.8);
  });

  it('is the distance to a capsule that tapers or swells, inside and out', () => {
    const capsules: [Vec3, Vec3, number, number][] = [
      [a, b, 0.5, 0.2],
      [[0.1, 0.2, -0.3], [0.6, -0.4, 0.5], 0.1, 0.3],
      // One end's sphere holds the other's: the capsule is that sphere.
      [a, [0, 0.2, 0], 0.5, 0.2],
      [a, [0, 0.2, 0], 0.2, 0.5],
    ];
    for (const [ca, cb, ra, rb] of capsules) {
      for (const x of [-0.7, -0.15, 0.05, 0.35, 0.9]) {
        for (const y of [-0.6, 0.1, 0.4, 1.3, 2.4]) {
          for (const z of [-0.25, 0.3]) {
            expect(sdCapsule(x, y, z, ca, cb, ra, rb)).toBeCloseTo(sweptDistance([x, y, z], ca, cb, ra, rb), 3);
          }
        }
      }
    }
  });

  it('becomes the larger sphere when both ends meet', () => {
    expect(sdCapsule(0.3, 1, 0, a, a, 0.5, 0.5)).toBeCloseTo(sdSphere(0.3, 1, 0, a, 0.5));
    expect(sdCapsule(0.3, 1, 0, a, a, 0.2, 0.5)).toBeCloseTo(sdSphere(0.3, 1, 0, a, 0.5));
  });
});

describe('sdEllipsoid', () => {
  const center: Vec3 = [0, 0, 0];
  const radii: Vec3 = [0.3, 0.2, 0.1];

  it('is zero at the end of each of its radii', () => {
    expect(sdEllipsoid(0.3, 0, 0, center, radii)).toBeCloseTo(0);
    expect(sdEllipsoid(0, -0.2, 0, center, radii)).toBeCloseTo(0);
    expect(sdEllipsoid(0, 0, 0.1, center, radii)).toBeCloseTo(0);
  });

  it('is the exact distance along its axes', () => {
    expect(sdEllipsoid(0.5, 0, 0, center, radii)).toBeCloseTo(0.2);
    expect(sdEllipsoid(0, 0, -0.4, center, radii)).toBeCloseTo(0.3);
  });

  it('is negative inside, down to its smallest radius at the center', () => {
    expect(sdEllipsoid(0.1, 0.1, 0, center, radii)).toBeLessThan(0);
    expect(sdEllipsoid(0, 0, 0, center, radii)).toBeCloseTo(-0.1);
  });

  it('becomes a sphere when its radii are equal', () => {
    for (const [x, y, z] of [[0.1, 0.2, 0.3], [1, -1, 0.5], [0, 0.05, 0]]) {
      expect(sdEllipsoid(x, y, z, [0, 0, 0.1], [0.4, 0.4, 0.4])).toBeCloseTo(sdSphere(x, y, z, [0, 0, 0.1], 0.4));
    }
  });
});

describe('sdBox', () => {
  const center: Vec3 = [0, 0, 0];

  it('is the exact distance to its faces', () => {
    const size: Vec3 = [2, 1, 0.5];
    expect(sdBox(1, 0, 0, center, size, 0)).toBeCloseTo(0);
    expect(sdBox(1.5, 0, 0, center, size, 0)).toBeCloseTo(0.5);
    expect(sdBox(0, 0, 0, center, size, 0)).toBeCloseTo(-0.25);
  });

  it('is measured from its corners beyond them', () => {
    expect(sdBox(2, 2, 0, center, [2, 2, 2], 0)).toBeCloseTo(Math.SQRT2);
  });

  it('rounds its edges and corners, without moving its faces', () => {
    expect(sdBox(1, 0, 0, center, [2, 2, 2], 0.2)).toBeCloseTo(0);
    // The sharp corner (1, 1, 1) is now outside, by the corner's distance to the rounded surface.
    expect(sdBox(1, 1, 1, center, [2, 2, 2], 0.2)).toBeCloseTo(0.2 * (Math.sqrt(3) - 1));
  });

  it('never rounds more than half its smallest side', () => {
    const size: Vec3 = [1, 1, 0.2];
    expect(sdBox(0.5, 0, 0, center, size, 0.5)).toBeCloseTo(0);
    expect(sdBox(0, 0, 0.1, center, size, 0.5)).toBeCloseTo(0);
  });
});

describe('sdTorus', () => {
  const center: Vec3 = [0, 0, 0];

  it('is measured from the circle through the middle of its tube', () => {
    expect(sdTorus(1, 0, 0, center, 'y', 1, 0.25)).toBeCloseTo(-0.25);
    expect(sdTorus(0, 0, -1.25, center, 'y', 1, 0.25)).toBeCloseTo(0);
    expect(sdTorus(1, 0.25, 0, center, 'y', 1, 0.25)).toBeCloseTo(0);
  });

  it('leaves a hole around its axis', () => {
    expect(sdTorus(0, 0, 0, center, 'y', 1, 0.25)).toBeCloseTo(0.75);
    expect(sdTorus(0, 0.5, 0, center, 'y', 1, 0.25)).toBeGreaterThan(0);
  });

  it('turns its hole towards the axis it is given', () => {
    // Facing Z, the ring stands up in the XY plane; facing X, in the YZ plane.
    expect(sdTorus(0, 1, 0, center, 'z', 1, 0.25)).toBeCloseTo(-0.25);
    expect(sdTorus(0, 0, 1, center, 'z', 1, 0.25)).toBeCloseTo(Math.SQRT2 - 0.25);
    expect(sdTorus(0, 0, 1, center, 'x', 1, 0.25)).toBeCloseTo(-0.25);
    expect(sdTorus(1, 0, 0, center, 'x', 1, 0.25)).toBeCloseTo(Math.SQRT2 - 0.25);
  });

  it('is measured from its center', () => {
    expect(sdTorus(2, 3, 1, [1, 3, 1], 'y', 1, 0.25)).toBeCloseTo(-0.25);
  });
});

describe('smoothMin', () => {
  it('is the plain minimum when k is 0', () => {
    expect(smoothMin(0.2, -0.1, 0)).toBe(-0.1);
  });

  it('is the plain minimum when the distances are further apart than k', () => {
    expect(smoothMin(0, 1, 0.4)).toBe(0);
  });

  it('never goes above the minimum, nor more than k / 4 below it', () => {
    const k = 0.4;
    for (const [x, y] of [[0, 0], [0.1, 0.3], [-0.2, 0.05], [0.25, 0.2]]) {
      const m = Math.min(x, y);
      expect(smoothMin(x, y, k)).toBeLessThanOrEqual(m);
      expect(smoothMin(x, y, k)).toBeGreaterThanOrEqual(m - k / 4 - 1e-12);
    }
  });

  it('does not depend on the order of its arguments', () => {
    expect(smoothMin(0.1, 0.3, 0.4)).toBeCloseTo(smoothMin(0.3, 0.1, 0.4));
  });
});

describe('smoothMax', () => {
  it('is the plain maximum when k is 0', () => {
    expect(smoothMax(0.2, -0.1, 0)).toBe(0.2);
  });

  it('never goes below the maximum, nor more than k / 4 above it', () => {
    const k = 0.4;
    for (const [x, y] of [[0, 0], [0.1, 0.3], [-0.2, 0.05], [0.25, 0.2]]) {
      const m = Math.max(x, y);
      expect(smoothMax(x, y, k)).toBeGreaterThanOrEqual(m);
      expect(smoothMax(x, y, k)).toBeLessThanOrEqual(m + k / 4 + 1e-12);
    }
  });
});

describe('smoothMinMix', () => {
  it('takes half from each where the distances are equal', () => {
    expect(smoothMinMix(0.2, 0.2, 0.4)).toBeCloseTo(0.5);
  });

  it('takes nothing, or everything, from b once the distances are k apart', () => {
    expect(smoothMinMix(0, 0.4, 0.4)).toBe(0);
    expect(smoothMinMix(0.4, 0, 0.4)).toBe(1);
  });

  it('takes from the nearer one only when k is 0, as the plain minimum does', () => {
    expect(smoothMinMix(0, 0.01, 0)).toBe(0);
    expect(smoothMinMix(0.01, 0, 0)).toBe(1);
  });

  it('shares between a and b, whatever their order', () => {
    for (const [x, y] of [[0.1, 0.3], [-0.2, 0.05], [0.25, 0.2]]) {
      expect(smoothMinMix(x, y, 0.4) + smoothMinMix(y, x, 0.4)).toBeCloseTo(1);
    }
  });

  it('eases from a to b, without a jump, as b gets nearer', () => {
    let previous = 0;
    for (let b = 0.5; b >= -0.5; b -= 0.001) {
      const mix = smoothMinMix(0, b, 0.4);
      expect(mix).toBeGreaterThanOrEqual(previous);
      expect(mix - previous).toBeLessThan(0.01);
      previous = mix;
    }
    expect(previous).toBe(1);
  });
});
