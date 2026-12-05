import { describe, expect, it } from 'vitest';
import { addPart, createCharacter, updatePart, type Character, type Shape } from '../src/core/character';
import { compileField, partAt } from '../src/core/field';
import { sdBox, sdCapsule, sdEllipsoid, sdSphere, sdTorus } from '../src/core/sdf';

function withShapes(...shapes: { shape: Shape; blend?: number; mirror?: boolean; carve?: boolean }[]): Character {
  let c = createCharacter();
  for (const { shape, blend = 0, mirror = false, carve = false } of shapes) {
    const added = addPart(c, shape.kind);
    c = updatePart(added.character, added.id, { shape, blend, mirror, carve });
  }
  return c;
}

describe('compileField', () => {
  it('is empty for a character without parts', () => {
    const { field, bounds } = compileField(createCharacter());
    expect(bounds).toBeNull();
    expect(field(0, 0, 0)).toBe(Infinity);
  });

  it('is the distance to the shape for a single part', () => {
    const { field, bounds } = compileField(withShapes({ shape: { kind: 'sphere', center: [1, 2, 3], radius: 0.5 } }));
    expect(field(1, 2, 4)).toBeCloseTo(sdSphere(1, 2, 4, [1, 2, 3], 0.5));
    expect(bounds).toEqual({ min: [0.5, 1.5, 2.5], max: [1.5, 2.5, 3.5] });
  });

  it('is the distance to the shape, inside a box around it, for every kind of shape', () => {
    const cases: [Shape, number, [number, number, number], [number, number, number]][] = [
      // A capsule that tapers: each end reaches as far as its own radius.
      [{ kind: 'capsule', a: [1, 1.8, 3], b: [1.4, 2.4, 3], radius: 0.2, radiusB: 0.1 }, sdCapsule(1.2, 2.1, 3, [1, 1.8, 3], [1.4, 2.4, 3], 0.2, 0.1), [0.8, 1.6, 2.8], [1.5, 2.5, 3.2]],
      [{ kind: 'ellipsoid', center: [1, 2, 3], radii: [0.3, 0.2, 0.1] }, sdEllipsoid(1.2, 2.1, 3, [1, 2, 3], [0.3, 0.2, 0.1]), [0.7, 1.8, 2.9], [1.3, 2.2, 3.1]],
      [{ kind: 'box', center: [1, 2, 3], size: [0.4, 0.2, 0.6], rounding: 0.05 }, sdBox(1.2, 2.1, 3, [1, 2, 3], [0.4, 0.2, 0.6], 0.05), [0.8, 1.9, 2.7], [1.2, 2.1, 3.3]],
      [{ kind: 'torus', center: [1, 2, 3], axis: 'x', radius: 0.5, tube: 0.1 }, sdTorus(1.2, 2.1, 3, [1, 2, 3], 'x', 0.5, 0.1), [0.9, 1.4, 2.4], [1.1, 2.6, 3.6]],
      [{ kind: 'torus', center: [1, 2, 3], axis: 'y', radius: 0.5, tube: 0.1 }, sdTorus(1.2, 2.1, 3, [1, 2, 3], 'y', 0.5, 0.1), [0.4, 1.9, 2.4], [1.6, 2.1, 3.6]],
      [{ kind: 'torus', center: [1, 2, 3], axis: 'z', radius: 0.5, tube: 0.1 }, sdTorus(1.2, 2.1, 3, [1, 2, 3], 'z', 0.5, 0.1), [0.4, 1.4, 2.9], [1.6, 2.6, 3.1]],
    ];
    for (const [shape, distance, min, max] of cases) {
      const { field, bounds } = compileField(withShapes({ shape }));
      expect(field(1.2, 2.1, 3)).toBeCloseTo(distance);
      for (let i = 0; i < 3; i++) {
        expect(bounds?.min[i]).toBeCloseTo(min[i]);
        expect(bounds?.max[i]).toBeCloseTo(max[i]);
      }
    }
  });

  it('adds the mirrored copy of a mirrored part', () => {
    const { field, bounds } = compileField(
      withShapes({ shape: { kind: 'sphere', center: [1, 0, 0], radius: 0.5 }, mirror: true }),
    );
    expect(field(-1, 0, 0)).toBeCloseTo(-0.5);
    expect(bounds?.min[0]).toBeCloseTo(-1.5);
  });

  it('mirrors every kind of shape', () => {
    const { field, bounds } = compileField(
      withShapes({ shape: { kind: 'box', center: [0.5, 0, 0], size: [0.4, 0.2, 0.2], rounding: 0 }, mirror: true }),
    );
    expect(field(-0.7, 0, 0)).toBeCloseTo(0);
    expect(field(-0.3, 0, 0)).toBeCloseTo(0);
    expect(bounds?.min[0]).toBeCloseTo(-0.7);
  });

  it('does not double a mirrored part that sits on the mirror plane', () => {
    const { field } = compileField(
      withShapes({ shape: { kind: 'sphere', center: [0, 0, 0], radius: 1 }, mirror: true, blend: 0.4 }),
    );
    expect(field(1, 0, 0)).toBeCloseTo(0);
  });

  it('does not double a torus that sits on the mirror plane', () => {
    const { field } = compileField(
      withShapes({ shape: { kind: 'torus', center: [0, 0, 0], axis: 'z', radius: 0.5, tube: 0.1 }, mirror: true, blend: 0.4 }),
    );
    expect(field(0.6, 0, 0)).toBeCloseTo(0);
  });

  it('does not swell a mirrored part that sits near the mirror plane', () => {
    const { field } = compileField(
      withShapes({ shape: { kind: 'sphere', center: [0.003, 0, 0], radius: 1 }, mirror: true, blend: 0.4 }),
    );
    // The top of the sphere: without blending, the part and its copy both nearly touch it.
    expect(Math.abs(field(0.003, 1, 0))).toBeLessThan(0.002);
  });

  it('still blends a mirrored part into its copy when they are well apart', () => {
    const { field } = compileField(
      withShapes({ shape: { kind: 'sphere', center: [0.3, 0, 0], radius: 0.5 }, mirror: true, blend: 0.2 }),
    );
    // Where the two surfaces cross, on the mirror plane, a blend of 0.2 digs 0.2 / 4 deep.
    expect(field(0, 0.4, 0)).toBeCloseTo(-0.05);
  });

  it('fills the gap between two blended parts', () => {
    const spheres = (blend: number) =>
      compileField(
        withShapes(
          { shape: { kind: 'sphere', center: [-0.55, 0, 0], radius: 0.5 } },
          { shape: { kind: 'sphere', center: [0.55, 0, 0], radius: 0.5 }, blend },
        ),
      ).field;
    expect(spheres(0)(0, 0, 0)).toBeGreaterThan(0);
    expect(spheres(0.3)(0, 0, 0)).toBeLessThan(0);
  });

  it('makes room in its bounds for the bulge of a blend', () => {
    const { bounds } = compileField(withShapes({ shape: { kind: 'sphere', center: [0, 0, 0], radius: 1 }, blend: 0.4 }));
    expect(bounds?.max[0]).toBeCloseTo(1.1);
  });

  it('leaves hidden parts out of the surface and of its bounds', () => {
    const c = withShapes(
      { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } },
      { shape: { kind: 'sphere', center: [3, 0, 0], radius: 0.5 } },
    );
    const { field, bounds } = compileField(updatePart(c, 'part-2', { hidden: true }));
    expect(field(3, 0, 0)).toBeCloseTo(2.5);
    expect(bounds?.max[0]).toBeCloseTo(0.5);
  });

  it('is empty when every part is hidden', () => {
    const c = withShapes({ shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } });
    expect(compileField(updatePart(c, 'part-1', { hidden: true })).bounds).toBeNull();
  });

  const ball: { shape: Shape } = { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } };

  it('carves a carving part out of the parts before it', () => {
    const { field } = compileField(withShapes(ball, { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true }));
    // Inside the hollow, the field measures to the carved surface.
    expect(field(0.3, 0, 0)).toBeCloseTo(0.1);
    // Away from it, the ball is left as it was.
    expect(field(-0.4, 0, 0)).toBeCloseTo(-0.1);
  });

  it('does not carve the parts after it', () => {
    const { field } = compileField(
      withShapes(
        ball,
        { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true },
        { shape: { kind: 'sphere', center: [0.4, 0, 0], radius: 0.15 } },
      ),
    );
    // An eye in its socket: the sphere listed after the hollow fills part of it again.
    expect(field(0.4, 0, 0)).toBeCloseTo(-0.15);
  });

  it('rounds the rim of the hollow with its blend', () => {
    const rim = (blend: number) =>
      compileField(withShapes(ball, { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.5 }, carve: true, blend })).field(
        0.25,
        Math.sqrt(0.1875),
        0,
      );
    // Where the two surfaces cross, a blend of 0.2 takes off 0.2 / 4 more.
    expect(rim(0)).toBeCloseTo(0);
    expect(rim(0.2)).toBeCloseTo(0.05);
  });

  it('carves a mirrored carving part on both sides', () => {
    const { field } = compileField(
      withShapes(ball, { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true, mirror: true }),
    );
    expect(field(-0.3, 0, 0)).toBeCloseTo(0.1);
  });

  it('leaves carving parts out of its bounds, blend included: carving only takes away', () => {
    const { bounds } = compileField(
      withShapes(ball, { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.4 }, carve: true, blend: 0.4 }),
    );
    expect(bounds).toEqual({ min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });
  });

  it('is empty when no part adds to the surface', () => {
    const { field, bounds } = compileField(withShapes({ ...ball, carve: true }));
    expect(bounds).toBeNull();
    expect(field(0, 0, 0)).toBe(Infinity);
  });
});

describe('partAt', () => {
  const c = withShapes(
    { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } },
    { shape: { kind: 'capsule', a: [1, 0, 0], b: [2, 0, 0], radius: 0.2, radiusB: 0.2 }, mirror: true },
  );

  it('finds the part whose surface is closest', () => {
    expect(partAt(c, [0, 0.5, 0])).toBe('part-1');
    expect(partAt(c, [1.5, 0.2, 0])).toBe('part-2');
  });

  it('finds the original part from a point on its mirrored copy', () => {
    expect(partAt(c, [-1.5, 0.2, 0])).toBe('part-2');
  });

  it('finds nothing in an empty character', () => {
    expect(partAt(createCharacter(), [0, 0, 0])).toBeNull();
  });

  it('picks nothing on a locked part, but still picks the parts next to it', () => {
    const locked = updatePart(c, 'part-1', { locked: true });
    expect(partAt(locked, [0, 0.5, 0])).toBeNull();
    expect(partAt(locked, [1.5, 0.2, 0])).toBe('part-2');
  });

  it('finds a carving part from a point on the hollow it carves', () => {
    const carved = withShapes(
      { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } },
      { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true },
    );
    expect(partAt(carved, [0.2, 0, 0])).toBe('part-2');
    expect(partAt(carved, [-0.5, 0, 0])).toBe('part-1');
  });

  it('never picks a hidden part', () => {
    expect(partAt(updatePart(c, 'part-1', { hidden: true }), [0, 0.5, 0])).toBe('part-2');
  });
});

describe('weigh', () => {
  const sum = (weights: number[]) => weights.reduce((a, b) => a + b, 0);
  const left: Shape = { kind: 'sphere', center: [-0.55, 0, 0], radius: 0.5 };
  const right: Shape = { kind: 'sphere', center: [0.55, 0, 0], radius: 0.5 };

  it('gives a single part all of the field, and the same distance', () => {
    const { field, weigh, partIds } = compileField(withShapes({ shape: left }));
    expect(partIds).toEqual(['part-1']);
    expect(weigh(0, 0.3, 0)).toEqual({ distance: field(0, 0.3, 0), weights: [1] });
  });

  it('gives each part its own surface, away from the blends', () => {
    const { weigh } = compileField(withShapes({ shape: left }, { shape: right, blend: 0.3 }));
    expect(weigh(-1.05, 0, 0).weights).toEqual([1, 0]);
    expect(weigh(1.05, 0, 0).weights).toEqual([0, 1]);
  });

  it('shares a blend half and half where both parts are as near', () => {
    const { weigh } = compileField(withShapes({ shape: left }, { shape: right, blend: 0.3 }));
    expect(weigh(0, 0.2, 0).weights[0]).toBeCloseTo(0.5);
    expect(weigh(0, 0.2, 0).weights[1]).toBeCloseTo(0.5);
  });

  it('eases from one part to the next across a blend, without a jump', () => {
    const { weigh } = compileField(withShapes({ shape: left }, { shape: right, blend: 0.3 }));
    let previous = 0;
    for (let x = -0.5; x <= 0.5; x += 0.002) {
      const share = weigh(x, 0.3, 0).weights[1];
      expect(share).toBeGreaterThanOrEqual(previous);
      expect(share - previous).toBeLessThan(0.02);
      previous = share;
    }
  });

  it('gives a hollow to the part that carves it, and the rest to the part it is carved out of', () => {
    const { weigh } = compileField(
      withShapes({ shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } }, { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true, blend: 0.05 }),
    );
    // The floor of the hollow, then the far side of the ball.
    expect(weigh(0.2, 0, 0).weights).toEqual([0, 1]);
    expect(weigh(-0.5, 0, 0).weights).toEqual([1, 0]);
  });

  it('gives the share of a mirrored copy to its part', () => {
    const { weigh } = compileField(
      withShapes({ shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.3 } }, { shape: { kind: 'sphere', center: [1, 0, 0], radius: 0.3 }, mirror: true }),
    );
    expect(weigh(-1.3, 0, 0).weights).toEqual([0, 1]);
  });

  it('leaves hidden parts out', () => {
    const c = withShapes({ shape: left }, { shape: right });
    const { partIds, weigh } = compileField(updatePart(c, 'part-1', { hidden: true }));
    expect(partIds).toEqual(['part-2']);
    expect(weigh(0.55, 0.5, 0).weights).toEqual([1]);
  });

  it('adds up to 1 and agrees with the field everywhere, with blends, carving and mirroring', () => {
    const { field, weigh } = compileField(
      withShapes(
        { shape: { kind: 'capsule', a: [0, -0.4, 0], b: [0, 0.4, 0], radius: 0.3, radiusB: 0.2 } },
        { shape: { kind: 'sphere', center: [0.3, 0.3, 0], radius: 0.2 }, blend: 0.15, mirror: true },
        { shape: { kind: 'box', center: [0, 0, 0.3], size: [0.3, 0.1, 0.2], rounding: 0.02 }, blend: 0.1, carve: true },
        { shape: { kind: 'torus', center: [0, -0.4, 0], axis: 'y', radius: 0.3, tube: 0.08 }, blend: 0.2 },
      ),
    );
    for (let i = 0; i < 500; i++) {
      // Points spread through the character and around it.
      const [x, y, z] = [Math.sin(i * 1.7) * 0.7, Math.sin(i * 2.3) * 0.7, Math.sin(i * 3.1) * 0.7];
      const { distance, weights } = weigh(x, y, z);
      expect(distance).toBe(field(x, y, z));
      expect(sum(weights)).toBeCloseTo(1, 12);
      for (const w of weights) expect(w).toBeGreaterThanOrEqual(0);
    }
  });

  it('gives no weight where no part adds to the surface', () => {
    expect(compileField(createCharacter()).weigh(0, 0, 0)).toEqual({ distance: Infinity, weights: [] });
    const onlyHollow = compileField(withShapes({ shape: left, carve: true }));
    expect(onlyHollow.weigh(0, 0, 0)).toEqual({ distance: Infinity, weights: [0] });
  });
});
