import { describe, expect, it } from 'vitest';
import { addPart, createCharacter, DEFAULT_COLOR, starterCharacter, updatePart, type Shape } from '../src/core/character';
import type { Box, ScalarField } from '../src/core/field';
import { colorMesh, meshCharacter, polygonize, sameSurface, type Mesh } from '../src/core/mesher';
import type { Vec3 } from '../src/core/vec3';
import { sdCapsule, sdSphere } from '../src/core/sdf';
import { isClosed, isManifold, pieceCount, triangleCount, volume } from './helpers';

const unitSphere: ScalarField = (x, y, z) => sdSphere(x, y, z, [0, 0, 0], 1);
const unitBox: Box = { min: [-1, -1, -1], max: [1, 1, 1] };

describe('polygonize', () => {
  const resolution = 40;
  const mesh = polygonize(unitSphere, unitBox, resolution);
  const cell = 2 / resolution;

  it('puts every vertex on the surface, within one grid cell', () => {
    for (let v = 0; v < mesh.positions.length; v += 3) {
      const r = Math.hypot(mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]);
      expect(Math.abs(r - 1)).toBeLessThan(cell);
    }
  });

  it('builds a closed, consistently oriented surface', () => {
    expect(triangleCount(mesh)).toBeGreaterThan(1000);
    expect(isClosed(mesh)).toBe(true);
  });

  it('faces outwards, with outward normals', () => {
    expect(volume(mesh)).toBeGreaterThan(0);
    for (let v = 0; v < mesh.positions.length; v += 3) {
      const r = Math.hypot(mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]);
      const dot =
        (mesh.normals[v] * mesh.positions[v] +
          mesh.normals[v + 1] * mesh.positions[v + 1] +
          mesh.normals[v + 2] * mesh.positions[v + 2]) /
        r;
      expect(dot).toBeGreaterThan(0.99);
    }
  });

  it('encloses the volume of the sphere', () => {
    expect(volume(mesh) / ((4 / 3) * Math.PI)).toBeCloseTo(1, 1);
  });

  it('encloses the volume of a capsule', () => {
    const capsule: ScalarField = (x, y, z) => sdCapsule(x, y, z, [0, -0.5, 0], [0, 0.5, 0], 0.4, 0.4);
    const m = polygonize(capsule, { min: [-0.4, -0.9, -0.4], max: [0.4, 0.9, 0.4] }, 48);
    const expected = Math.PI * 0.4 ** 2 * 1 + (4 / 3) * Math.PI * 0.4 ** 3;
    expect(isClosed(m)).toBe(true);
    expect(volume(m) / expected).toBeCloseTo(1, 1);
  });

  it('keeps separate shapes separate', () => {
    const two: ScalarField = (x, y, z) =>
      Math.min(sdSphere(x, y, z, [-1, 0, 0], 0.5), sdSphere(x, y, z, [1, 0, 0], 0.5));
    const m = polygonize(two, { min: [-1.5, -0.5, -0.5], max: [1.5, 0.5, 0.5] }, 60);
    expect(pieceCount(m)).toBe(2);
    expect(isClosed(m)).toBe(true);
  });

  it('keeps shapes apart that nearly touch within a grid cell, rather than pinching them together', () => {
    // Two balls 0.03 apart along the diagonal, in cells 0.05 wide or so.
    const d = (0.5 + 0.015) / Math.sqrt(3);
    const two: ScalarField = (x, y, z) =>
      Math.min(sdSphere(x, y, z, [-d, -d, -d], 0.5), sdSphere(x, y, z, [d, d, d], 0.5));
    for (const res of [40, 41, 43]) {
      const m = polygonize(two, unitBox, res);
      expect(pieceCount(m)).toBe(2);
      expect(isManifold(m)).toBe(true);
    }
  });

  it('gets finer as the resolution grows', () => {
    const coarse = polygonize(unitSphere, unitBox, 16);
    const fine = polygonize(unitSphere, unitBox, 64);
    expect(triangleCount(fine)).toBeGreaterThan(4 * triangleCount(coarse));
  });

  it('returns an empty mesh for a flat box', () => {
    expect(polygonize(unitSphere, { min: [0, 0, 0], max: [0, 0, 0] }, 32).positions.length).toBe(0);
  });
});

/**
 * The volume of a capsule `length` long, tapering from radius ra to rb: a cone frustum between two
 * spherical caps. Its side meets each end sphere where its slope matches: sin = (ra - rb) / length.
 */
function taperedVolume(length: number, ra: number, rb: number): number {
  const sin = (ra - rb) / length;
  const cos2 = 1 - sin * sin;
  const cap = (height: number, r: number) => (Math.PI * height * height * (3 * r - height)) / 3;
  const frustum = ((Math.PI * length * cos2) / 3) * cos2 * (ra * ra + ra * rb + rb * rb);
  return frustum + cap(ra * (1 + sin), ra) + cap(rb * (1 - sin), rb);
}

/** The volume where two spheres of radius r1 and r2, whose centers are d apart, overlap. */
function lensVolume(r1: number, r2: number, d: number): number {
  return (Math.PI * (r1 + r2 - d) ** 2 * (d * d + 2 * d * (r1 + r2) - 3 * (r1 - r2) ** 2)) / (12 * d);
}

/** A character made of these parts, in this order, with no blend unless given one. */
function withParts(...parts: { shape: Shape; carve?: boolean; blend?: number; color?: string }[]) {
  let c = createCharacter();
  for (const { shape, carve = false, blend = 0, color = DEFAULT_COLOR } of parts) {
    const added = addPart(c, shape.kind);
    c = updatePart(added.character, added.id, { shape, carve, blend, color });
  }
  return c;
}

/** The color of each vertex, as [r, g, b]. */
function vertexColors(m: Mesh): Vec3[] {
  return Array.from({ length: m.colors.length / 3 }, (_, v) => [m.colors[3 * v], m.colors[3 * v + 1], m.colors[3 * v + 2]]);
}

describe('meshCharacter', () => {
  it('returns an empty mesh for a character without parts', () => {
    const m = meshCharacter(createCharacter(), 48);
    expect(m.positions.length).toBe(0);
    expect(m.indices.length).toBe(0);
  });

  it('meshes every kind of shape into a closed piece of the right volume', () => {
    const cases: [Shape, number][] = [
      [{ kind: 'capsule', a: [0, -0.4, 0], b: [0, 0.4, 0], radius: 0.35, radiusB: 0.15 }, taperedVolume(0.8, 0.35, 0.15)],
      [{ kind: 'ellipsoid', center: [0, 0, 0], radii: [0.5, 0.3, 0.2] }, (4 / 3) * Math.PI * 0.5 * 0.3 * 0.2],
      [{ kind: 'box', center: [0, 0, 0], size: [0.8, 0.5, 0.4], rounding: 0 }, 0.8 * 0.5 * 0.4],
      [{ kind: 'torus', center: [0, 0, 0], axis: 'y', radius: 0.5, tube: 0.15 }, 2 * Math.PI ** 2 * 0.5 * 0.15 ** 2],
    ];
    for (const [shape, expected] of cases) {
      const added = addPart(createCharacter(), shape.kind);
      const m = meshCharacter(updatePart(added.character, added.id, { shape }), 64);
      expect(isClosed(m)).toBe(true);
      expect(pieceCount(m)).toBe(1);
      expect(volume(m) / expected).toBeCloseTo(1, 1);
    }
  });

  it('carves a carving part out of the shape before it', () => {
    const m = meshCharacter(
      withParts(
        { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } },
        { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true },
      ),
      64,
    );
    expect(pieceCount(m)).toBe(1);
    expect(isManifold(m)).toBe(true); // the sharp rim of the hollow included
    // The ball, less the lens where the two spheres overlap.
    expect(volume(m) / ((4 / 3) * Math.PI * 0.5 ** 3 - lensVolume(0.5, 0.3, 0.5))).toBeCloseTo(1, 1);
  });

  it('keeps a sharp crease a clean manifold where it crosses the grid at an angle', () => {
    const c = withParts(
      { shape: { kind: 'sphere', center: [-0.2, -0.2, -0.2], radius: 0.5 } },
      { shape: { kind: 'sphere', center: [0.2, 0.2, 0.2], radius: 0.5 } },
    );
    for (const res of [52, 76]) expect(isManifold(meshCharacter(c, res))).toBe(true);
  });

  it('cuts a part in two with a carving part right across it', () => {
    const m = meshCharacter(
      withParts(
        { shape: { kind: 'capsule', a: [-0.6, 0, 0], b: [0.6, 0, 0], radius: 0.2, radiusB: 0.2 } },
        { shape: { kind: 'box', center: [0, 0, 0], size: [0.2, 1, 1], rounding: 0 }, carve: true },
      ),
      64,
    );
    expect(pieceCount(m)).toBe(2);
    expect(isManifold(m)).toBe(true);
  });

  it('meshes the starter golem as a clean manifold at the editor’s levels of detail', () => {
    for (const res of [40, 48, 80]) expect(isManifold(meshCharacter(starterCharacter(), res))).toBe(true);
  });

  it('meshes the starter golem as a single closed piece', () => {
    const m = meshCharacter(starterCharacter(), 64);
    const vertexCount = m.positions.length / 3;
    expect(vertexCount).toBeGreaterThan(1000);
    expect(Math.max(...m.indices)).toBeLessThan(vertexCount);
    expect(pieceCount(m)).toBe(1);
    expect(volume(m)).toBeGreaterThan(0);
  });
});

describe('vertex colors', () => {
  const red = '#ff0000';
  const blue = '#0000ff';

  it('gives each vertex the color of the part that makes the surface there', () => {
    const m = meshCharacter(
      withParts(
        { shape: { kind: 'sphere', center: [-0.5, 0, 0], radius: 0.3 }, color: red },
        { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, color: blue },
      ),
      48,
    );
    expect(m.colors.length).toBe(m.positions.length);
    vertexColors(m).forEach((color, v) => {
      const expected = m.positions[3 * v] < 0 ? [1, 0, 0] : [0, 0, 1];
      for (let i = 0; i < 3; i++) expect(color[i]).toBeCloseTo(expected[i], 5);
    });
  });

  it('fades one color into the other across a blend', () => {
    const m = meshCharacter(
      withParts(
        { shape: { kind: 'sphere', center: [-0.2, 0, 0], radius: 0.3 }, color: red },
        { shape: { kind: 'sphere', center: [0.2, 0, 0], radius: 0.3 }, color: blue, blend: 0.2 },
      ),
      64,
    );
    const colors = vertexColors(m);
    // Red and blue in shares that add up to all of it.
    for (const [r, g, b] of colors) {
      expect(g).toBeCloseTo(0, 5);
      expect(r + b).toBeCloseTo(1, 5);
    }
    expect(colors.some(([r]) => r > 0.2 && r < 0.8)).toBe(true);
  });

  it('gives a hollow the color of the part that carves it', () => {
    const m = meshCharacter(
      withParts(
        { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } },
        { shape: { kind: 'sphere', center: [0.5, 0, 0], radius: 0.3 }, carve: true, color: red },
      ),
      64,
    );
    const colors = vertexColors(m);
    let inHollow = 0;
    colors.forEach(([r, g, b], v) => {
      // Well inside the ball, the surface can only be the hollow's.
      if (Math.hypot(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]) > 0.45) return;
      inHollow++;
      expect([r, g, b]).toEqual([1, 0, 0]);
    });
    expect(inHollow).toBeGreaterThan(50);
  });
});

describe('colorMesh', () => {
  it('colors a surface again without changing it', () => {
    const golem = starterCharacter();
    const m = meshCharacter(golem, 40);
    const recolored = colorMesh(updatePart(golem, 'part-2', { color: '#3a7bd5' }), m);
    expect(recolored.positions).toBe(m.positions);
    expect(recolored.indices).toBe(m.indices);
    expect(recolored.colors).not.toEqual(m.colors);
  });
});

describe('sameSurface', () => {
  const golem = starterCharacter();

  it('tells when only colors changed', () => {
    expect(sameSurface(golem, updatePart(golem, 'part-2', { color: '#3a7bd5' }))).toBe(true);
  });

  it('tells when the surface changed', () => {
    expect(sameSurface(golem, updatePart(golem, 'part-2', { blend: 0.3 }))).toBe(false);
    expect(sameSurface(golem, updatePart(golem, 'part-2', { hidden: true }))).toBe(false);
    expect(sameSurface(golem, addPart(golem, 'sphere').character)).toBe(false);
  });
});
