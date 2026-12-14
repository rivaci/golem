import { describe, expect, it } from 'vitest';
import { starterCharacter, updatePart } from '../src/core/character';
import type { Box, ScalarField } from '../src/core/field';
import { emptyMesh, meshCharacter, polygonize, type Mesh } from '../src/core/mesher';
import { sdSphere } from '../src/core/sdf';
import { triangleFrame, unwrap, type UnwrappedMesh } from '../src/core/unwrap';
import { cross, dot, scale, type Vec3 } from '../src/core/vec3';

const ball: ScalarField = (x, y, z) => sdSphere(x, y, z, [0, 0, 0], 1);
const box: Box = { min: [-1, -1, -1], max: [1, 1, 1] };
/** A ball, painted plainly: unwrap only needs a mesh. */
const ballMesh: Mesh = { ...polygonize(ball, box, 24), colors: new Float32Array(0), materials: [], patterned: [], patternWeights: new Float32Array(0) };
const golem = updatePart(starterCharacter(), 'part-2', {
  roughness: 0.3,
  metalness: 1,
  pattern: { kind: 'cells', color: '#000000', scale: 0.1, relief: 0.5 },
});
const golemMesh = meshCharacter(golem, 48);

/** How many triangles cover each texel center of a `size` by `size` image, strictly inside. */
function coverage(m: UnwrappedMesh, size: number, label: (t: number) => number = () => 1): Int32Array {
  const image = new Int32Array(size * size);
  for (let t = 0; t < m.indices.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [m.uvs[2 * m.indices[3 * t + k]] * size, m.uvs[2 * m.indices[3 * t + k] + 1] * size]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-12) continue;
    const [x0, x1] = [Math.floor(Math.min(a[0], b[0], c[0])), Math.ceil(Math.max(a[0], b[0], c[0]))];
    const [y0, y1] = [Math.floor(Math.min(a[1], b[1], c[1])), Math.ceil(Math.max(a[1], b[1], c[1]))];
    for (let y = Math.max(y0, 0); y < Math.min(y1, size); y++) {
      for (let x = Math.max(x0, 0); x < Math.min(x1, size); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        // Barycentric weights, all positive inside.
        const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
        const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 > 1e-6 && w1 > 1e-6 && w2 > 1e-6) image[y * size + x] = image[y * size + x] === 0 ? label(t) : -1;
      }
    }
  }
  return image;
}

/** For each triangle, its group of triangles joined through shared vertices: its chart. */
function chartOf(m: UnwrappedMesh): Int32Array {
  const parent = Array.from({ length: m.uvs.length / 2 }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let t = 0; t < m.indices.length; t += 3) {
    parent[find(m.indices[t + 1])] = find(m.indices[t]);
    parent[find(m.indices[t + 2])] = find(m.indices[t]);
  }
  return Int32Array.from({ length: m.indices.length / 3 }, (_, t) => find(m.indices[3 * t]) + 1);
}

describe('unwrap', () => {
  const unwrapped = [ballMesh, golemMesh].map((m) => [m, unwrap(m)] as const);

  it('gives every vertex a place in the texture', () => {
    for (const [, u] of unwrapped) {
      for (const value of u.uvs) expect(value >= 0 && value <= 1).toBe(true);
    }
  });

  it('keeps every triangle, in order, on the same points', () => {
    for (const [m, u] of unwrapped) {
      expect(u.indices.length).toBe(m.indices.length);
      u.indices.forEach((vertex, i) => expect(u.sources[vertex]).toBe(m.indices[i]));
      u.sources.forEach((source, v) => {
        for (let k = 0; k < 3; k++) {
          expect(u.positions[3 * v + k]).toBe(m.positions[3 * source + k]);
          expect(u.normals[3 * v + k]).toBe(m.normals[3 * source + k]);
        }
      });
      expect(u.materials).toBe(m.materials);
    }
    // The golem's colors and pattern weights come along.
    const [, u] = unwrapped[1];
    expect(u.patterned).toBe(golemMesh.patterned);
    u.sources.forEach((source, v) => {
      expect(u.colors[3 * v + 1]).toBe(golemMesh.colors[3 * source + 1]);
      expect(u.patternWeights[v]).toBe(golemMesh.patternWeights[source]);
    });
  });

  it('splits vertices only along seams', () => {
    const [m, u] = unwrapped[0];
    const vertexCount = m.positions.length / 3;
    expect(u.sources.length).toBeGreaterThan(vertexCount);
    expect(u.sources.length).toBeLessThan(vertexCount * 1.3);
  });

  it('flattens a ball into six charts, one for each side', () => {
    const [, u] = unwrapped[0];
    expect(new Set(chartOf(u)).size).toBe(6);
  });

  it('lays no triangle over another', () => {
    for (const [, u] of unwrapped) expect(coverage(u, 512).includes(-1)).toBe(false);
  });

  it('leaves the gutter between charts', () => {
    const size = 256;
    const gutter = 4;
    const u = unwrap(golemMesh, { size, gutter });
    const charts = chartOf(u);
    const image = coverage(u, size, (t) => charts[t]);
    // Texels of different charts are never closer than the gutter (less one texel, for the rounding of their edges).
    const reach = gutter - 2;
    let tooClose = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const here = image[y * size + x];
        if (here <= 0) continue;
        for (let dy = -reach; dy <= reach; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            const [nx, ny] = [x + dx, y + dy];
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const there = image[ny * size + nx];
            if (there > 0 && there !== here) tooClose++;
          }
        }
      }
    }
    expect(tooClose).toBe(0);
  });

  it('squeezes no triangle by more than 2', () => {
    const [, u] = unwrapped[1];
    const ratios: number[] = [];
    for (let t = 0; t < u.indices.length / 3; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => u.indices[3 * t + k]);
      const p = (v: number) => [u.positions[3 * v], u.positions[3 * v + 1], u.positions[3 * v + 2]];
      const [pa, pb, pc] = [p(a), p(b), p(c)];
      const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
      const e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
      const area = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
      if (area < 1e-6) continue; // slivers are too thin to measure
      const uv = Math.abs(
        (u.uvs[2 * b] - u.uvs[2 * a]) * (u.uvs[2 * c + 1] - u.uvs[2 * a + 1]) -
          (u.uvs[2 * c] - u.uvs[2 * a]) * (u.uvs[2 * b + 1] - u.uvs[2 * a + 1]),
      );
      ratios.push(uv / area);
    }
    expect(Math.max(...ratios) / Math.min(...ratios)).toBeLessThan(2 * 1.01);
  });

  it('cuts a chart that would cover itself once flat', () => {
    // A ramp that climbs one and a half turns round a post: it faces up all the way, so seen from
    // above, its second turn lies over its first.
    const positions: number[] = [];
    const indices: number[] = [];
    const steps = 60;
    for (let s = 0; s <= steps; s++) {
      const angle = (s / steps) * 3 * Math.PI;
      const y = (s / steps) * 0.3;
      for (const r of [0.5, 1]) positions.push(r * Math.cos(angle), y, -r * Math.sin(angle));
    }
    for (let s = 0; s < steps; s++) {
      const [a, b, c, d] = [2 * s, 2 * s + 1, 2 * s + 2, 2 * s + 3];
      indices.push(a, b, d, a, d, c);
    }
    const ramp: Mesh = {
      positions: Float32Array.from(positions),
      normals: new Float32Array(positions.length),
      colors: new Float32Array(positions.length),
      indices: Uint32Array.from(indices),
      materials: [],
      patterned: [],
      patternWeights: new Float32Array(0),
    };
    const u = unwrap(ramp);
    expect(coverage(u, 512).includes(-1)).toBe(false);
    expect(new Set(chartOf(u)).size).toBeGreaterThan(1);
  });

  it('gives each vertex a tangent along u, square to its normal, with a sign that points up the image', () => {
    for (const [, u] of unwrapped) {
      const vector = (values: Float32Array, size: number, v: number): Vec3 => [values[size * v], values[size * v + 1], values[size * v + 2]];
      let wrong = 0;
      for (let v = 0; v < u.uvs.length / 2; v++) {
        const tangent = vector(u.tangents, 4, v);
        if (Math.abs(Math.hypot(...tangent) - 1) > 1e-5) wrong++;
        if (Math.abs(dot(tangent, vector(u.normals, 3, v))) > 1e-5) wrong++;
        if (Math.abs(u.tangents[4 * v + 3]) !== 1) wrong++;
      }
      for (let t = 0; t < u.indices.length / 3; t++) {
        const frame = triangleFrame(u, t);
        if (!frame) continue;
        for (let corner = 0; corner < 3; corner++) {
          const v = u.indices[3 * t + corner];
          const tangent = vector(u.tangents, 4, v);
          const bitangent = scale(cross(vector(u.normals, 3, v), tangent), u.tangents[4 * v + 3]);
          // Along u, and the bitangent against v, which runs down the image.
          if (dot(tangent, frame[0]) <= 0) wrong++;
          if (dot(bitangent, frame[1]) >= 0) wrong++;
        }
      }
      expect(wrong).toBe(0);
    }
  });

  it('unwraps an empty mesh into nothing', () => {
    expect(unwrap(emptyMesh()).uvs.length).toBe(0);
  });
});
