import type { Character } from './character';
import { compileField, type Box, type ScalarField } from './field';

/**
 * An indexed triangle mesh: x, y, z per vertex, a unit normal per vertex, and three vertex
 * indices per triangle, counter-clockwise when seen from outside.
 */
export interface Mesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export function emptyMesh(): Mesh {
  return { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0) };
}

/** The character's surface, with `resolution` grid cells along the longest side of its bounding box. */
export function meshCharacter(character: Character, resolution: number): Mesh {
  const { field, bounds } = compileField(character);
  return bounds ? polygonize(field, bounds, resolution) : emptyMesh();
}

// The 12 edges of a grid cell, as pairs of corners. Corner c sits at offset
// (c & 1, (c >> 1) & 1, (c >> 2) & 1) from the cell's lowest corner.
const CELL_EDGES: [number, number][] = [];
for (let c = 0; c < 8; c++) {
  for (const bit of [1, 2, 4]) if (!(c & bit)) CELL_EDGES.push([c, c | bit]);
}

/** Empty cells added around the box, so that the surface never touches the border of the grid. */
const PADDING = 2;

/**
 * Turns the zero level of a signed distance field into a closed triangle mesh, with naive
 * surface nets: one vertex in every grid cell the surface crosses (the average of the points
 * where it crosses the cell's edges), then one quad for every grid edge the surface crosses,
 * joining the four cells around that edge.
 */
export function polygonize(field: ScalarField, bounds: Box, resolution: number): Mesh {
  const size = [0, 1, 2].map((i) => bounds.max[i] - bounds.min[i]);
  const longest = Math.max(...size);
  if (!(longest > 0) || !(resolution >= 1)) return emptyMesh();
  const h = longest / resolution;
  const [ox, oy, oz] = [0, 1, 2].map((i) => bounds.min[i] - PADDING * h);
  const [nx, ny, nz] = size.map((s) => Math.ceil(s / h) + 2 * PADDING + 1); // sample points per axis

  // 1. Sample the field at every grid point.
  const values = new Float32Array(nx * ny * nz);
  let n = 0;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) values[n++] = field(ox + i * h, oy + j * h, oz + k * h);
    }
  }
  const stepY = nx;
  const stepZ = nx * ny;

  // 2. One vertex per cell with corners on both sides of the surface.
  const [cx, cy, cz] = [nx - 1, ny - 1, nz - 1];
  const cellVertex = new Int32Array(cx * cy * cz).fill(-1);
  const positions: number[] = [];
  const corner = new Float64Array(8);
  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        const base = i + j * stepY + k * stepZ;
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const v = values[base + (c & 1) + ((c >> 1) & 1) * stepY + ((c >> 2) & 1) * stepZ];
          corner[c] = v;
          if (v < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let px = 0;
        let py = 0;
        let pz = 0;
        let crossings = 0;
        for (const [c0, c1] of CELL_EDGES) {
          const v0 = corner[c0];
          const v1 = corner[c1];
          if (v0 < 0 === v1 < 0) continue;
          const t = v0 / (v0 - v1); // where the field reaches zero along the edge
          px += (c0 & 1) + ((c1 & 1) - (c0 & 1)) * t;
          py += ((c0 >> 1) & 1) + (((c1 >> 1) & 1) - ((c0 >> 1) & 1)) * t;
          pz += ((c0 >> 2) & 1) + (((c1 >> 2) & 1) - ((c0 >> 2) & 1)) * t;
          crossings++;
        }
        cellVertex[i + j * cx + k * cx * cy] = positions.length / 3;
        positions.push(ox + (i + px / crossings) * h, oy + (j + py / crossings) * h, oz + (k + pz / crossings) * h);
      }
    }
  }

  // 3. One quad per grid edge with ends on both sides of the surface.
  const indices: number[] = [];
  const cell = (i: number, j: number, k: number) => cellVertex[i + j * cx + k * cx * cy];
  const distanceSq = (a: number, b: number) => {
    const dx = positions[3 * a] - positions[3 * b];
    const dy = positions[3 * a + 1] - positions[3 * b + 1];
    const dz = positions[3 * a + 2] - positions[3 * b + 2];
    return dx * dx + dy * dy + dz * dz;
  };
  // a, b, c, d go round the edge so that the quad faces the edge's positive direction;
  // when the inside is at the far end, the quad must face the other way.
  const quad = (a: number, b: number, c: number, d: number, facesPositive: boolean) => {
    if (!facesPositive) [b, d] = [d, b];
    if (distanceSq(a, c) <= distanceSq(b, d)) indices.push(a, b, c, a, c, d);
    else indices.push(a, b, d, b, c, d);
  };
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const here = i + j * stepY + k * stepZ;
        const inside = values[here] < 0;
        if (i < cx && j > 0 && j < cy && k > 0 && k < cz && inside !== values[here + 1] < 0) {
          quad(cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k), inside);
        }
        if (j < cy && i > 0 && i < cx && k > 0 && k < cz && inside !== values[here + stepY] < 0) {
          quad(cell(i - 1, j, k - 1), cell(i - 1, j, k), cell(i, j, k), cell(i, j, k - 1), inside);
        }
        if (k < cz && i > 0 && i < cx && j > 0 && j < cy && inside !== values[here + stepZ] < 0) {
          quad(cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k), inside);
        }
      }
    }
  }

  // 4. Normals from the gradient of the field, which is smoother than averaging faces.
  const normals = new Float32Array(positions.length);
  const e = h / 2;
  for (let v = 0; v < positions.length; v += 3) {
    const [x, y, z] = [positions[v], positions[v + 1], positions[v + 2]];
    const gx = field(x + e, y, z) - field(x - e, y, z);
    const gy = field(x, y + e, z) - field(x, y - e, z);
    const gz = field(x, y, z + e) - field(x, y, z - e);
    const length = Math.hypot(gx, gy, gz);
    if (length > 0) {
      normals[v] = gx / length;
      normals[v + 1] = gy / length;
      normals[v + 2] = gz / length;
    } else {
      normals[v + 1] = 1;
    }
  }

  return { positions: Float32Array.from(positions), normals, indices: Uint32Array.from(indices) };
}
