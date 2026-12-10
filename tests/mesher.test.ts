import { describe, expect, it } from 'vitest';
import { addPart, createCharacter, DEFAULT_COLOR, starterCharacter, updatePart, type Part, type Pattern, type Shape } from '../src/core/character';
import { compileField, type Box, type ScalarField } from '../src/core/field';
import { meshCharacter, paintMesh, paintOf, PIXEL_PATTERNS, polygonize, sameSurface, type Mesh, type Surface } from '../src/core/mesher';
import { DEFAULT_MATERIAL } from '../src/core/materials';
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
function withParts(...parts: ({ shape: Shape } & Partial<Pick<Part, 'carve' | 'blend' | 'color' | 'roughness' | 'metalness'>>)[]) {
  let c = createCharacter();
  for (const { shape, carve = false, blend = 0, color = DEFAULT_COLOR, ...material } of parts) {
    const added = addPart(c, shape.kind);
    c = updatePart(added.character, added.id, { shape, carve, blend, color, ...DEFAULT_MATERIAL, ...material });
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

describe('paintMesh', () => {
  const metal = { roughness: 0.3, metalness: 1 };
  /** Two balls side by side, the left one clay and the right one metal, `gap` apart. */
  const clayAndMetal = (gap: number, blend = 0) =>
    withParts(
      { shape: { kind: 'sphere', center: [-0.2 - gap / 2, 0, 0], radius: 0.3 } },
      { shape: { kind: 'sphere', center: [0.2 + gap / 2, 0, 0], radius: 0.3 }, blend, ...metal },
    );
  /** Each triangle, as its sorted vertex indices. */
  const triangles = (m: Surface) =>
    Array.from({ length: m.indices.length / 3 }, (_, t) => [...m.indices.subarray(3 * t, 3 * t + 3)].sort().join());

  it('paints a surface again without moving it', () => {
    const golem = starterCharacter();
    const m = meshCharacter(golem, 40);
    const repainted = paintMesh(updatePart(golem, 'part-2', { color: '#3a7bd5' }), m);
    expect(repainted.positions).toBe(m.positions);
    expect(repainted.colors).not.toEqual(m.colors);
  });

  it('gives the whole surface one material when all parts have the same', () => {
    const m = meshCharacter(starterCharacter(), 40);
    expect(m.materials).toEqual([{ ...DEFAULT_MATERIAL, start: 0, count: m.indices.length }]);
  });

  it('gives each triangle the material that prevails at it', () => {
    const m = meshCharacter(clayAndMetal(0.6), 48);
    expect(m.materials.map(({ roughness, metalness }) => ({ roughness, metalness }))).toEqual([DEFAULT_MATERIAL, metal]);
    m.materials.forEach(({ start, count }, i) => {
      for (let n = start; n < start + count; n++) {
        const x = m.positions[3 * m.indices[n]];
        expect(i === 0 ? x < 0 : x > 0).toBe(true);
      }
    });
  });

  it('splits a blend between the two materials, keeping every triangle', () => {
    const c = clayAndMetal(0, 0.2);
    const unpainted = polygonize(compileField(c).field, compileField(c).bounds!, 48);
    const m = paintMesh(c, unpainted);
    expect(m.materials).toHaveLength(2);
    expect(m.materials[0].start).toBe(0);
    expect(m.materials[1].start).toBe(m.materials[0].count);
    expect(m.materials[0].count + m.materials[1].count).toBe(m.indices.length);
    expect(triangles(m).sort()).toEqual(triangles(unpainted).sort());
    expect(isClosed(m)).toBe(true);
  });

  it('gives parts with the same roughness and metalness the same material', () => {
    const c = withParts(
      { shape: { kind: 'sphere', center: [-0.6, 0, 0], radius: 0.2 }, ...metal },
      { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.2 } },
      { shape: { kind: 'sphere', center: [0.6, 0, 0], radius: 0.2 }, ...metal },
    );
    expect(meshCharacter(c, 48).materials).toHaveLength(2);
  });

  it('leaves out the materials of hidden parts, and of parts that make no triangle', () => {
    const c = clayAndMetal(0.6);
    expect(meshCharacter(updatePart(c, c.parts[1].id, { hidden: true }), 48).materials).toHaveLength(1);
    // A metal part inside the clay one shows nowhere.
    const inside = withParts(
      { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 } },
      { shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.1 }, ...metal },
    );
    expect(meshCharacter(inside, 48).materials).toHaveLength(1);
  });
});

describe('patterns', () => {
  const ball = (center: Vec3, pattern: Pattern | null, mirror = false) => {
    const { character, id } = addPart(createCharacter(), 'sphere');
    return updatePart(character, id, { shape: { kind: 'sphere', center, radius: 0.3 }, blend: 0, color: '#ffffff', pattern, mirror });
  };
  const black: Pattern = { kind: 'noise', color: '#000000', scale: 0.1, relief: 0.5 };

  it('mixes the part’s color with the pattern’s, differently from place to place', () => {
    const paint = paintOf(ball([0, 0, 0], black).parts[0]);
    const greys = Array.from({ length: 200 }, (_, i) => {
      const [r, g, b] = paint(Math.sin(i) * 0.3, Math.cos(i * 1.7) * 0.3, ((i % 13) - 6) * 0.05);
      // White and black mixed: a grey, from black to white.
      expect(g).toBeCloseTo(r, 5);
      expect(b).toBeCloseTo(r, 5);
      expect(r >= 0 && r <= 1).toBe(true);
      return r;
    });
    expect(Math.max(...greys) - Math.min(...greys)).toBeGreaterThan(0.5);
  });

  it('leaves the patterns out of the vertex colors, with the weights the 3D view needs to draw them', () => {
    // A patterned ball melted into a plain one.
    let c = ball([-0.2, 0, 0], black);
    const added = addPart(c, 'sphere');
    c = updatePart(added.character, added.id, { shape: { kind: 'sphere', center: [0.2, 0, 0], radius: 0.3 }, blend: 0.2, color: '#ff0000' });
    const m = meshCharacter(c, 40);
    expect(m.patterned).toEqual([c.parts[0]]);
    expect(m.patternWeights.length).toBe(m.positions.length / 3);
    const weigh = compileField(c).weigh;
    vertexColors(m).forEach(([r, g, b], v) => {
      // White fading into red, with no black from the pattern.
      expect(r).toBeCloseTo(1, 5);
      expect(g).toBeCloseTo(b, 5);
      const { weights } = weigh(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]);
      expect(m.patternWeights[v]).toBeCloseTo(weights[0], 5);
    });
    const shares = [...m.patternWeights];
    expect(Math.min(...shares)).toBeLessThan(0.01);
    expect(Math.max(...shares)).toBeGreaterThan(0.99);
  });

  it('mixes into the vertex colors the patterns of parts past the ones the 3D view draws', () => {
    let c = createCharacter();
    for (let i = 0; i <= PIXEL_PATTERNS; i++) {
      const added = addPart(c, 'sphere');
      const shape: Shape = { kind: 'sphere', center: [i * 0.4, 0, 0], radius: 0.15 };
      c = updatePart(added.character, added.id, { shape, blend: 0, color: '#ffffff', pattern: black });
    }
    const m = meshCharacter(c, 120);
    expect(m.patterned).toEqual(c.parts.slice(0, PIXEL_PATTERNS));
    // Only the last ball, beyond the others, has grey vertices.
    const greyXs = vertexColors(m).flatMap(([r], v) => (r < 0.99 ? [m.positions[3 * v]] : []));
    expect(greyXs.length).toBeGreaterThan(10);
    expect(Math.min(...greyXs)).toBeGreaterThan(PIXEL_PATTERNS * 0.4 - 0.2);
  });

  it('moves the pattern with the part', () => {
    const here = paintOf(ball([0, 0, 0], black).parts[0]);
    const there = paintOf(ball([0.5, 0.25, -1], black).parts[0]);
    for (const [x, y, z] of [[0.3, 0, 0], [-0.1, 0.2, 0.15], [0.05, -0.25, -0.1]] as Vec3[]) {
      const [r, g, b] = there(x + 0.5, y + 0.25, z - 1);
      expect([r, g, b].map((c) => c.toFixed(6))).toEqual(here(x, y, z).map((c) => c.toFixed(6)));
    }
  });

  it('mirrors the pattern on a mirrored part’s copy', () => {
    const part = ball([0.4, 0.1, 0], { ...black, kind: 'cells' }, true).parts[0];
    const paint = paintOf(part);
    for (const [x, y, z] of [[0.5, 0.2, 0.1], [0.3, -0.1, 0.2], [0.65, 0, -0.15]] as Vec3[]) {
      expect(paint(-x, y, z)).toEqual(paint(x, y, z));
    }
    // Without the mirror, the other side is just further along the pattern.
    const plain = paintOf({ ...part, mirror: false });
    expect(plain(-0.5, 0.2, 0.1)).not.toEqual(plain(0.5, 0.2, 0.1));
  });

  it('scales the pattern with its size', () => {
    const part = ball([0, 0, 0], black).parts[0];
    const small = paintOf(part);
    const large = paintOf({ ...part, pattern: { ...black, scale: 0.2 } });
    expect(large(0.2, 0.1, -0.06)).toEqual(small(0.1, 0.05, -0.03));
  });
});

describe('sameSurface', () => {
  const golem = starterCharacter();

  it('tells when only colors, materials or patterns changed', () => {
    expect(sameSurface(golem, updatePart(golem, 'part-2', { color: '#3a7bd5' }))).toBe(true);
    expect(sameSurface(golem, updatePart(golem, 'part-2', { roughness: 0.3, metalness: 1 }))).toBe(true);
    expect(sameSurface(golem, updatePart(golem, 'part-2', { pattern: { kind: 'cells', color: '#000000', scale: 0.1, relief: 0.5 } }))).toBe(true);
  });

  it('tells when the surface changed', () => {
    expect(sameSurface(golem, updatePart(golem, 'part-2', { blend: 0.3 }))).toBe(false);
    expect(sameSurface(golem, updatePart(golem, 'part-2', { hidden: true }))).toBe(false);
    expect(sameSurface(golem, addPart(golem, 'sphere').character)).toBe(false);
  });
});
