import { describe, expect, it } from 'vitest';
import { sdCapsule, sdSphere, smoothMin } from '../src/core/sdf';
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

describe('sdCapsule', () => {
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [0, 2, 0];

  it('is measured from the segment, not only from its ends', () => {
    expect(sdCapsule(1, 1, 0, a, b, 0.5)).toBeCloseTo(0.5);
    expect(sdCapsule(0, 1, 0, a, b, 0.5)).toBeCloseTo(-0.5);
  });

  it('is rounded beyond both ends', () => {
    expect(sdCapsule(0, 3, 0, a, b, 0.5)).toBeCloseTo(0.5);
    expect(sdCapsule(0, -1, 0, a, b, 0.5)).toBeCloseTo(0.5);
  });

  it('becomes a sphere when both ends meet', () => {
    expect(sdCapsule(0.3, 1, 0, a, a, 0.5)).toBeCloseTo(sdSphere(0.3, 1, 0, a, 0.5));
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
