import { describe, expect, it } from 'vitest';
import type { Shape } from '../src/core/character';
import { handlesOf, moveHandle } from '../src/core/handles';

const sphere: Shape = { kind: 'sphere', center: [0, 1, 0], radius: 0.2 };
const capsule: Shape = { kind: 'capsule', a: [0, 0, 0], b: [0, 2, 0], radius: 0.1, radiusB: 0.05 };
const others: Shape[] = [
  { kind: 'ellipsoid', center: [0, 1, 0], radii: [0.3, 0.2, 0.1] },
  { kind: 'box', center: [0, 1, 0], size: [0.4, 0.3, 0.2], rounding: 0.05 },
  { kind: 'torus', center: [0, 1, 0], axis: 'z', radius: 0.3, tube: 0.1 },
];

describe('handles', () => {
  it('gives a sphere one handle, at its center', () => {
    expect(handlesOf(sphere)).toEqual({ center: [0, 1, 0] });
  });

  it('gives a capsule a handle in its middle and one at each end', () => {
    expect(handlesOf(capsule)).toEqual({ middle: [0, 1, 0], a: [0, 0, 0], b: [0, 2, 0] });
  });

  it('moves a sphere by its center', () => {
    expect(moveHandle(sphere, 'center', [1, 2, 3])).toEqual({ ...sphere, center: [1, 2, 3] });
  });

  it('gives the other shapes one handle, at their center, which moves the whole shape', () => {
    for (const shape of others) {
      expect(handlesOf(shape)).toEqual({ center: [0, 1, 0] });
      expect(moveHandle(shape, 'center', [1, 2, 3])).toEqual({ ...shape, center: [1, 2, 3] });
    }
  });

  it('moves one end of a capsule without the other', () => {
    expect(moveHandle(capsule, 'b', [1, 2, 0])).toEqual({ ...capsule, b: [1, 2, 0] });
  });

  it('moves the whole capsule by its middle', () => {
    expect(moveHandle(capsule, 'middle', [1, 1, 1])).toEqual({ ...capsule, a: [1, 0, 1], b: [1, 2, 1] });
  });

  it('refuses a handle the shape does not have', () => {
    expect(() => moveHandle(sphere, 'a', [0, 0, 0])).toThrow(/no "a" handle/);
    expect(() => moveHandle(capsule, 'center', [0, 0, 0])).toThrow(/no "center" handle/);
    expect(() => moveHandle(others[1], 'middle', [0, 0, 0])).toThrow(/no "middle" handle/);
  });
});
