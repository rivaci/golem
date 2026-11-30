import { describe, expect, it } from 'vitest';
import type { Shape } from '../src/core/character';
import { handlesOf, moveHandle } from '../src/core/handles';

const sphere: Shape = { kind: 'sphere', center: [0, 1, 0], radius: 0.2 };
const capsule: Shape = { kind: 'capsule', a: [0, 0, 0], b: [0, 2, 0], radius: 0.1 };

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

  it('moves one end of a capsule without the other', () => {
    expect(moveHandle(capsule, 'b', [1, 2, 0])).toEqual({ ...capsule, b: [1, 2, 0] });
  });

  it('moves the whole capsule by its middle', () => {
    expect(moveHandle(capsule, 'middle', [1, 1, 1])).toEqual({ ...capsule, a: [1, 0, 1], b: [1, 2, 1] });
  });

  it('refuses a handle the shape does not have', () => {
    expect(() => moveHandle(sphere, 'a', [0, 0, 0])).toThrow(/no "a" handle/);
    expect(() => moveHandle(capsule, 'center', [0, 0, 0])).toThrow(/no "center" handle/);
  });
});
