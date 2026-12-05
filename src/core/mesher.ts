import type { Character } from './character';
import { linearRgb } from './color';
import { compileField, type Box, type ScalarField } from './field';

/**
 * An indexed triangle mesh: x, y, z per vertex, a unit normal per vertex, and three vertex
 * indices per triangle, counter-clockwise when seen from outside.
 */
export interface Surface {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** A character's surface, with a color per vertex: red, green and blue in linear light, from 0 to 1. */
export interface Mesh extends Surface {
  colors: Float32Array;
}

export function emptyMesh(): Mesh {
  const none = new Float32Array(0);
  return { positions: none, normals: none, colors: none, indices: new Uint32Array(0) };
}

/** The character's surface, with `resolution` grid cells along the longest side of its bounding box. */
export function meshCharacter(character: Character, resolution: number): Mesh {
  const { field, bounds } = compileField(character);
  return bounds ? colorMesh(character, polygonize(field, bounds, resolution)) : emptyMesh();
}

/**
 * The character's colors on a surface meshed from it: each vertex mixes the colors of the parts
 * with how much each makes the surface there (see CompiledField.weigh), so that colors fade into
 * each other across a blend, and a hollow takes the color of the part that carves it.
 */
export function colorMesh(character: Character, surface: Surface): Mesh {
  const { partIds, weigh } = compileField(character);
  const colorOf = new Map(character.parts.map((part) => [part.id, linearRgb(part.color)]));
  const palette = partIds.map((id) => colorOf.get(id)!);
  const p = surface.positions;
  const colors = new Float32Array(p.length);
  for (let v = 0; v < p.length; v += 3) {
    const { weights } = weigh(p[v], p[v + 1], p[v + 2]);
    for (let i = 0; i < weights.length; i++) {
      const [r, g, b] = palette[i];
      colors[v] += weights[i] * r;
      colors[v + 1] += weights[i] * g;
      colors[v + 2] += weights[i] * b;
    }
  }
  return { ...surface, colors };
}

/**
 * Whether two characters make the same surface, and differ at most in their colors: the mesh of
 * one then only needs new colors to show the other (see colorMesh).
 */
export function sameSurface(a: Character, b: Character): boolean {
  const withoutColor = (part: Character['parts'][number]) => JSON.stringify({ ...part, color: '' });
  return a.parts.length === b.parts.length && a.parts.every((part, i) => part === b.parts[i] || withoutColor(part) === withoutColor(b.parts[i]));
}

// The 12 edges of a grid cell, as pairs of corners. Corner c sits at offset
// (c & 1, (c >> 1) & 1, (c >> 2) & 1) from the cell's lowest corner.
const CELL_EDGES: [number, number][] = [];
for (let c = 0; c < 8; c++) {
  for (const bit of [1, 2, 4]) if (!(c & bit)) CELL_EDGES.push([c, c | bit]);
}
/** The edge that goes from corner c along axis a (0, 1 or 2 for X, Y or Z), at c * 3 + a. */
const EDGE_FROM = new Int8Array(24).fill(-1);
CELL_EDGES.forEach(([c0, c1], e) => (EDGE_FROM[c0 * 3 + Math.log2(c1 - c0)] = e));

/** The 6 faces of a cell, each as its 4 corners in order around it. */
const CELL_FACES: number[][] = [];
for (const normal of [1, 2, 4]) {
  const [s, t] = [1, 2, 4].filter((bit) => bit !== normal);
  for (const side of [0, normal]) CELL_FACES.push([side, side | s, side | s | t, side | t]);
}
/** The 4 edges of each face, in the same order: edge q joins the face's corners q and q + 1. */
const FACE_EDGES = CELL_FACES.map((corners) =>
  corners.map((c, q) => {
    const d = corners[(q + 1) % 4];
    return c < d ? EDGE_FROM[c * 3 + Math.log2(d - c)] : EDGE_FROM[d * 3 + Math.log2(c - d)];
  }),
);

/** The corners of a face of the grid, in order around it, as steps along its two axes. */
const FACE_OFFSETS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/** Empty cells added around the box, so that the surface never touches the border of the grid. */
const PADDING = 2;

/**
 * On a face whose corners, in order around it, go inside, outside, inside, outside (or the other
 * way round), whether the surface leaves corners a and c joined across the face, rather than b and
 * d. The face is crossed by two curves either way; the field, read as varying smoothly across the
 * face, decides which corners they cut off: a and c are joined when the field takes their side at
 * its saddle point (the asymptotic decider). It gives the same answer whatever corner comes first,
 * so the two cells on either side of a face always agree.
 */
function joinsAC(a: number, b: number, c: number, d: number): boolean {
  return (a * c - b * d) / (a + c - b - d) < 0 === a < 0;
}

/**
 * Turns the zero level of a signed distance field into a closed triangle mesh, with surface nets:
 * one vertex in every grid cell the surface crosses (the average of the points where it crosses
 * the cell's edges), then one quad for every grid edge the surface crosses, joining the four cells
 * around that edge.
 *
 * Where two sheets of the surface cross the same cell, as near a sharp crease, the cell gets a
 * vertex for each, and a face of the cell that two sheets cross gets a vertex for each: with a
 * single vertex, the sheets would meet at a point or along an edge, and the mesh would not be a
 * clean manifold (every edge shared by exactly two triangles, every vertex surrounded by one fan of
 * them), which 3D printing needs.
 */
export function polygonize(field: ScalarField, bounds: Box, resolution: number): Surface {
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

  // 2. One vertex per cell with corners on both sides of the surface, or one per sheet of the
  // surface where several cross the cell.
  const [cx, cy, cz] = [nx - 1, ny - 1, nz - 1];
  const cellVertex = new Int32Array(cx * cy * cz).fill(-1);
  /** The cells that several sheets cross, and which sheet crosses each of their edges (its vertex comes that far after the first). */
  const sheeted = new Uint8Array(cx * cy * cz);
  const sheetsOf = new Map<number, Int8Array>();
  const positions: number[] = [];
  const corner = new Float64Array(8);
  const parent = new Int8Array(12); // edges joined into sheets, as a union-find
  const root = (e: number) => {
    while (parent[e] !== e) e = parent[e];
    return e;
  };
  const join = (e0: number, e1: number) => (parent[root(e0)] = root(e1));
  const sheetOfRoot = new Int8Array(12);
  const sheetOfEdge = new Int8Array(12);
  const sums = new Float64Array(12 * 3);
  const counts = new Int32Array(12);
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
        // On each face, the surface joins the crossed edges in pairs; the pairs link up into one
        // loop of edges around each sheet.
        for (let e = 0; e < 12; e++) parent[e] = e;
        for (let f = 0; f < 6; f++) {
          const corners = CELL_FACES[f];
          const edges = FACE_EDGES[f];
          const v0 = corner[corners[0]];
          const v1 = corner[corners[1]];
          const v2 = corner[corners[2]];
          const v3 = corner[corners[3]];
          if (v0 < 0 !== v1 < 0 && v1 < 0 !== v2 < 0 && v2 < 0 !== v3 < 0) {
            // Crossed by two curves: around corners 1 and 3, or around corners 0 and 2.
            if (joinsAC(v0, v1, v2, v3)) {
              join(edges[0], edges[1]);
              join(edges[2], edges[3]);
            } else {
              join(edges[3], edges[0]);
              join(edges[1], edges[2]);
            }
            continue;
          }
          // Crossed by one curve, between the two edges whose ends differ, or by none.
          let first = -1;
          for (let q = 0; q < 4; q++) {
            if (corner[corners[q]] < 0 === corner[corners[(q + 1) & 3]] < 0) continue;
            if (first < 0) first = edges[q];
            else join(first, edges[q]);
          }
        }
        let sheets = 0;
        sheetOfRoot.fill(-1);
        for (let e = 0; e < 12; e++) {
          const [c0, c1] = CELL_EDGES[e];
          const v0 = corner[c0];
          const v1 = corner[c1];
          if (v0 < 0 === v1 < 0) continue;
          const r = root(e);
          if (sheetOfRoot[r] < 0) {
            sheetOfRoot[r] = sheets;
            sums[3 * sheets] = sums[3 * sheets + 1] = sums[3 * sheets + 2] = 0;
            counts[sheets++] = 0;
          }
          const s = (sheetOfEdge[e] = sheetOfRoot[r]);
          const t = v0 / (v0 - v1); // where the field reaches zero along the edge
          sums[3 * s] += (c0 & 1) + ((c1 & 1) - (c0 & 1)) * t;
          sums[3 * s + 1] += ((c0 >> 1) & 1) + (((c1 >> 1) & 1) - ((c0 >> 1) & 1)) * t;
          sums[3 * s + 2] += ((c0 >> 2) & 1) + (((c1 >> 2) & 1) - ((c0 >> 2) & 1)) * t;
          counts[s]++;
        }
        const cellIndex = i + j * cx + k * cx * cy;
        cellVertex[cellIndex] = positions.length / 3;
        if (sheets > 1) {
          sheeted[cellIndex] = 1;
          sheetsOf.set(cellIndex, sheetOfEdge.slice());
        }
        for (let s = 0; s < sheets; s++) {
          const n = counts[s];
          positions.push(ox + (i + sums[3 * s] / n) * h, oy + (j + sums[3 * s + 1] / n) * h, oz + (k + sums[3 * s + 2] / n) * h);
        }
      }
    }
  }
  /** The vertex of the sheet that crosses a cell's edge. */
  const vertexOf = (cellIndex: number, edge: number) =>
    sheeted[cellIndex] ? cellVertex[cellIndex] + sheetsOf.get(cellIndex)![edge] : cellVertex[cellIndex];

  // 3. One quad per grid edge with ends on both sides of the surface, joining the vertices of the
  // four cells around it; across a face that two sheets cross, it goes through that sheet's vertex
  // on the face.
  const pointStep = [1, stepY, stepZ];
  const cellStep = [1, cx, cx * cy];
  const cellCount = [cx, cy, cz];
  const firstFaceVertex = positions.length / 3;
  const faceVertex = new Map<number, number>();
  const p = [0, 0, 0];
  /**
   * Where the sheet through the grid edge from point p along axis a crosses a face of the grid next
   * to it, or -1 when a single sheet crosses that face. The face lies across axis `normal` and
   * along axes a and w, from p, or from one step back along w when `back` is true.
   */
  const faceVertexOf = (here: number, a: number, normal: number, w: number, back: boolean) => {
    const low = back ? here - pointStep[w] : here;
    const v0 = values[low];
    const v1 = values[low + pointStep[a]];
    const v2 = values[low + pointStep[a] + pointStep[w]];
    const v3 = values[low + pointStep[w]];
    if (v0 < 0 === v1 < 0 || v1 < 0 === v2 < 0 || v2 < 0 === v3 < 0) return -1;
    // Its corners, in order around it: 0 at `low`, 1 along a, 2 along both, 3 along w.
    const corners = [low, low + pointStep[a], low + pointStep[a] + pointStep[w], low + pointStep[w]];
    // The curve through the edge cuts off one of the edge's ends, the one not joined across the face.
    const ac = joinsAC(v0, v1, v2, v3);
    const q = back ? (ac ? 3 : 2) : ac ? 1 : 0;
    const [qa, qw] = FACE_OFFSETS[q];
    // The same face and corner whichever of the corner's two edges asks.
    const key = ((low * 3 + normal) * 2 + (a < w ? qa : qw)) * 2 + (a < w ? qw : qa);
    let vertex = faceVertex.get(key);
    if (vertex === undefined) {
      // Halfway between where the curve crosses the two edges at that corner.
      const point = [p[0], p[1], p[2]];
      if (back) point[w]--;
      const vq = values[corners[q]];
      for (const n of [(q + 1) % 4, (q + 3) % 4]) {
        const t = vq / (vq - values[corners[n]]);
        point[a] += (qa + (FACE_OFFSETS[n][0] - qa) * t) / 2;
        point[w] += (qw + (FACE_OFFSETS[n][1] - qw) * t) / 2;
      }
      vertex = positions.length / 3;
      positions.push(ox + point[0] * h, oy + point[1] * h, oz + point[2] * h);
      faceVertex.set(key, vertex);
    }
    return vertex;
  };
  const indices: number[] = [];
  const distanceSq = (a: number, b: number) => {
    const dx = positions[3 * a] - positions[3 * b];
    const dy = positions[3 * a + 1] - positions[3 * b + 1];
    const dz = positions[3 * a + 2] - positions[3 * b + 2];
    return dx * dx + dy * dy + dz * dz;
  };
  const ring = new Int32Array(8);
  let ringSize = 0;
  const add = (vertex: number) => {
    if (vertex >= 0) ring[ringSize++] = vertex;
  };
  for (p[2] = 0; p[2] < nz; p[2]++) {
    for (p[1] = 0; p[1] < ny; p[1]++) {
      for (p[0] = 0; p[0] < nx; p[0]++) {
        const here = p[0] + p[1] * stepY + p[2] * stepZ;
        const inside = values[here] < 0;
        for (let a = 0; a < 3; a++) {
          // Going round the edge through u, then v, faces its positive direction.
          const u = (a + 1) % 3;
          const v = (a + 2) % 3;
          if (p[a] >= cellCount[a] || p[u] === 0 || p[u] >= cellCount[u] || p[v] === 0 || p[v] >= cellCount[v]) continue;
          if (inside === values[here + pointStep[a]] < 0) continue;
          const cell = p[0] + p[1] * cx + p[2] * cx * cy;
          const bu = 1 << u;
          const bv = 1 << v;
          // The four cells around the edge (by the corner of each that the edge starts from), and
          // between each cell and the next, the face they share.
          ringSize = 0;
          add(vertexOf(cell - cellStep[u] - cellStep[v], EDGE_FROM[(bu | bv) * 3 + a]));
          add(faceVertexOf(here, a, u, v, true));
          add(vertexOf(cell - cellStep[v], EDGE_FROM[bv * 3 + a]));
          add(faceVertexOf(here, a, v, u, false));
          add(vertexOf(cell, EDGE_FROM[a]));
          add(faceVertexOf(here, a, u, v, false));
          add(vertexOf(cell - cellStep[u], EDGE_FROM[bu * 3 + a]));
          add(faceVertexOf(here, a, v, u, true));
          // When the inside is at the far end, the polygon must face the other way.
          if (!inside) ring.subarray(1, ringSize).reverse();
          if (ringSize === 4) {
            const qa = ring[0];
            const qb = ring[1];
            const qc = ring[2];
            const qd = ring[3];
            if (distanceSq(qa, qc) <= distanceSq(qb, qd)) indices.push(qa, qb, qc, qa, qc, qd);
            else indices.push(qa, qb, qd, qb, qc, qd);
          } else {
            // A fan from a vertex on a face: its diagonals belong to this polygon only.
            let start = 0;
            while (ring[start] < firstFaceVertex) start++;
            for (let s = 1; s < ringSize - 1; s++) {
              indices.push(ring[start], ring[(start + s) % ringSize], ring[(start + s + 1) % ringSize]);
            }
          }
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
