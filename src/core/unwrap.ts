import type { Mesh } from './mesher';
import { cross, dot, normalize, scale, sub, type Vec3 } from './vec3';

/**
 * A mesh unwrapped for a texture: each vertex has a place in the texture, and vertices are split
 * where charts meet, since a vertex on a seam has a place in each. The triangles keep their order,
 * so the mesh's materials still apply.
 */
export interface UnwrappedMesh extends Mesh {
  /** u and v per vertex, from 0 to 1: u across the image, v down it, as glTF reads them. */
  uvs: Float32Array;
  /** The vertex of the mesh that each vertex comes from. */
  sources: Uint32Array;
  /**
   * x, y, z and w per vertex, as glTF's TANGENT: the way u grows along the surface, square to the
   * normal, and a sign w such that cross(normal, tangent) * w points the way v shrinks, up the
   * image. A normal map is drawn in these directions (see bakeTextures).
   */
  tangents: Float32Array;
}

/** The texture the mesh is unwrapped for: its width and height in texels, and how many to leave between charts. */
export interface TextureLayout {
  size: number;
  gutter: number;
}

export const DEFAULT_LAYOUT: TextureLayout = { size: 1024, gutter: 4 };

/** A set of triangles laid flat together in the texture, and where it goes. */
interface Chart {
  triangles: number[];
  /** Its extent once flattened, in the mesh's units. */
  minU: number;
  minV: number;
  width: number;
  height: number;
  /** Where its corner goes in the square the charts are packed into, in the same units. */
  x: number;
  y: number;
}

/**
 * Unwraps a closed mesh into a texture: triangles that face the same way (towards +X, -X, +Y, -Y,
 * +Z or -Z) and touch make a chart, laid flat by looking at it from that side, so that none of its
 * triangles is squeezed by more than 2; the charts are then packed into a square, `gutter` texels
 * apart, so that colors baked into one never bleed into the next.
 */
export function unwrap(mesh: Mesh, layout: TextureLayout = DEFAULT_LAYOUT): UnwrappedMesh {
  const { positions, indices } = mesh;
  const triangleCount = indices.length / 3;

  // 1. Which way each triangle faces: 2 * axis, plus 1 when it faces the negative way.
  const normals = Array.from({ length: triangleCount }, (_, t) => normalOf(positions, indices, t));
  const facing = new Uint8Array(triangleCount);
  normals.forEach((n, t) => {
    const axis = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
    facing[t] = 2 * axis + (n[axis] < 0 ? 1 : 0);
  });
  // Along the boundary between two ways, at 45° or so, triangles swap from one to the other and
  // leave islands, each of which would make a chart. A triangle whose neighbors mostly face
  // another way joins them, as long as it faces within 60° of it.
  const across = neighborsOf(indices, positions.length / 3);
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let t = 0; t < triangleCount; t++) {
      const [f0, f1, f2] = [0, 1, 2].map((edge) => (across[3 * t + edge] >= 0 ? facing[across[3 * t + edge]] : -1));
      const majority = f0 === f1 || f0 === f2 ? f0 : f1 === f2 ? f1 : -1;
      if (majority < 0 || majority === facing[t]) continue;
      const n = normals[t];
      const toward = (majority & 1 ? -1 : 1) * n[majority >> 1];
      if (toward >= 0.5 * Math.hypot(n[0], n[1], n[2])) {
        facing[t] = majority;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 2. Each triangle seen from the side it faces: u and v for each of its corners. Seen that way,
  // a chart keeps every triangle the right way round.
  const flat = new Float64Array(triangleCount * 6);
  for (let t = 0; t < triangleCount; t++) {
    const axis = facing[t] >> 1;
    const sign = facing[t] & 1 ? -1 : 1;
    for (let corner = 0; corner < 3; corner++) {
      const p = 3 * indices[3 * t + corner];
      flat[6 * t + 2 * corner] = sign * positions[p + ((axis + 1) % 3)];
      flat[6 * t + 2 * corner + 1] = positions[p + ((axis + 2) % 3)];
    }
  }

  // 3. Charts: triangles that face the same way, joined through the edges they share; a chart that
  // would cover itself once flat (a surface winding round, say) is cut until no part of it does.
  const charts = groupByFacing(across, facing)
    .flatMap((triangles) => untangle(triangles, flat))
    .map((triangles) => extentOf(triangles, flat));

  // 4. The charts packed into a square, wide enough apart for the gutter once scaled to the texture.
  let gap = 0;
  let side = pack(charts, gap);
  for (let attempt = 0; attempt < 8 && gap < (layout.gutter / layout.size) * side; attempt++) {
    gap = (layout.gutter / layout.size) * side * 1.02;
    side = pack(charts, gap);
  }

  // 5. A vertex for each vertex of the mesh in each chart it belongs to.
  const vertexCount = positions.length / 3;
  const split = new Map<number, number>();
  const sources: number[] = [];
  const uvs: number[] = [];
  const out = new Uint32Array(indices.length);
  charts.forEach((chart, c) => {
    for (const t of chart.triangles) {
      for (let corner = 0; corner < 3; corner++) {
        const source = indices[3 * t + corner];
        const key = c * vertexCount + source;
        let vertex = split.get(key);
        if (vertex === undefined) {
          vertex = sources.length;
          split.set(key, vertex);
          sources.push(source);
          uvs.push(
            (flat[6 * t + 2 * corner] - chart.minU + chart.x) / side,
            (flat[6 * t + 2 * corner + 1] - chart.minV + chart.y) / side,
          );
        }
        out[3 * t + corner] = vertex;
      }
    }
  });
  const pick = (values: Float32Array, size = 3) => {
    const picked = new Float32Array(sources.length * size);
    sources.forEach((source, v) => picked.set(values.subarray(size * source, size * source + size), size * v));
    return picked;
  };
  const unwrapped = {
    positions: pick(mesh.positions),
    normals: pick(mesh.normals),
    colors: pick(mesh.colors),
    indices: out,
    materials: mesh.materials,
    patterned: mesh.patterned,
    patternWeights: pick(mesh.patternWeights, mesh.patterned.length),
    uvs: Float32Array.from(uvs),
    sources: Uint32Array.from(sources),
  };
  return { ...unwrapped, tangents: tangentsOf(unwrapped) };
}

/** Each triangle's dP/du and dP/dv: how far along the surface a step of u, or of v, goes. Null for a triangle flat in the texture. */
export function triangleFrame(mesh: Pick<UnwrappedMesh, 'positions' | 'uvs' | 'indices'>, t: number): [Vec3, Vec3] | null {
  const { positions: p, uvs, indices } = mesh;
  const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
  const [du1, dv1, du2, dv2] = [uvs[2 * b] - uvs[2 * a], uvs[2 * b + 1] - uvs[2 * a + 1], uvs[2 * c] - uvs[2 * a], uvs[2 * c + 1] - uvs[2 * a + 1]];
  const r = du1 * dv2 - du2 * dv1;
  if (r === 0) return null;
  const dpdu: Vec3 = [0, 0, 0];
  const dpdv: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const [e1, e2] = [p[3 * b + k] - p[3 * a + k], p[3 * c + k] - p[3 * a + k]];
    dpdu[k] = (e1 * dv2 - e2 * dv1) / r;
    dpdv[k] = (e2 * du1 - e1 * du2) / r;
  }
  return [dpdu, dpdv];
}

/** The tangents of an unwrapped mesh (see UnwrappedMesh.tangents), from the triangles round each vertex. */
function tangentsOf(mesh: Omit<UnwrappedMesh, 'tangents'>): Float32Array {
  const vertexCount = mesh.positions.length / 3;
  // dP/du, then dP/dv, summed over the triangles round each vertex. They all lie in one chart, which
  // is flattened along one axis, so they nearly agree.
  const sums = new Float64Array(vertexCount * 6);
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    const frame = triangleFrame(mesh, t);
    if (!frame) continue;
    for (let corner = 0; corner < 3; corner++) {
      const v = mesh.indices[3 * t + corner];
      for (let k = 0; k < 3; k++) {
        sums[6 * v + k] += frame[0][k];
        sums[6 * v + 3 + k] += frame[1][k];
      }
    }
  }
  const tangents = new Float32Array(vertexCount * 4);
  for (let v = 0; v < vertexCount; v++) {
    const n: Vec3 = [mesh.normals[3 * v], mesh.normals[3 * v + 1], mesh.normals[3 * v + 2]];
    const dpdu: Vec3 = [sums[6 * v], sums[6 * v + 1], sums[6 * v + 2]];
    const dpdv: Vec3 = [sums[6 * v + 3], sums[6 * v + 4], sums[6 * v + 5]];
    // Square to the normal; any direction square to it where u does not grow along the surface.
    let tangent = normalize(sub(dpdu, scale(n, dot(n, dpdu))));
    if (!tangent) tangent = normalize(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))!;
    tangents.set([...tangent, dot(cross(n, tangent), dpdv) > 0 ? -1 : 1], 4 * v);
  }
  return tangents;
}

/** A triangle's normal, as long as twice its area. */
function normalOf(positions: Float32Array, indices: Uint32Array, t: number): [number, number, number] {
  const [a, b, c] = [3 * indices[3 * t], 3 * indices[3 * t + 1], 3 * indices[3 * t + 2]];
  const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
  const e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
  return [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
}

/** The triangle across each edge of each triangle (3 per triangle), or -1 where there is none. */
function neighborsOf(indices: Uint32Array, vertexCount: number): Int32Array {
  const triangleCount = indices.length / 3;
  const across = new Int32Array(indices.length).fill(-1);
  const open = new Map<number, number>(); // an edge seen once, and where
  for (let t = 0; t < triangleCount; t++) {
    for (let corner = 0; corner < 3; corner++) {
      const a = indices[3 * t + corner];
      const b = indices[3 * t + ((corner + 1) % 3)];
      const key = Math.min(a, b) * vertexCount + Math.max(a, b);
      const other = open.get(key);
      if (other === undefined) {
        open.set(key, 3 * t + corner);
      } else {
        across[3 * t + corner] = Math.floor(other / 3);
        across[other] = t;
        open.delete(key);
      }
    }
  }
  return across;
}

/** The triangles in groups that face the same way and are joined through shared edges. */
function groupByFacing(across: Int32Array, facing: Uint8Array): number[][] {
  const triangleCount = facing.length;
  const group = new Int32Array(triangleCount).fill(-1);
  const groups: number[][] = [];
  for (let first = 0; first < triangleCount; first++) {
    if (group[first] >= 0) continue;
    const members = [first];
    group[first] = groups.length;
    for (let n = 0; n < members.length; n++) {
      const t = members[n];
      for (let corner = 0; corner < 3; corner++) {
        const next = across[3 * t + corner];
        if (next >= 0 && group[next] < 0 && facing[next] === facing[t]) {
          group[next] = groups.length;
          members.push(next);
        }
      }
    }
    groups.push(members);
  }
  return groups;
}

/** A chart cut into charts that do not cover themselves once flat: in two, across its longer side, until none does. */
function untangle(triangles: number[], flat: Float64Array): number[][] {
  if (!coversItself(triangles, flat)) return [triangles];
  const centers = triangles.map((t) => [(flat[6 * t] + flat[6 * t + 2] + flat[6 * t + 4]) / 3, (flat[6 * t + 1] + flat[6 * t + 3] + flat[6 * t + 5]) / 3]);
  const { width, height } = extentOf(triangles, flat);
  const axis = width >= height ? 0 : 1;
  const order = triangles.map((_, i) => i).sort((i, j) => centers[i][axis] - centers[j][axis]);
  const half = Math.ceil(order.length / 2);
  return [order.slice(0, half), order.slice(half)].flatMap((part) => untangle(part.map((i) => triangles[i]), flat));
}

/** Whether two of the triangles overlap once flat. Touching along an edge or at a corner does not count. */
function coversItself(triangles: number[], flat: Float64Array): boolean {
  if (triangles.length < 2) return false;
  // Only triangles that share a cell of a grid over the chart can overlap.
  const { minU, minV, width, height } = extentOf(triangles, flat);
  const cells = Math.max(1, Math.ceil(Math.sqrt(triangles.length)));
  const cellSize = Math.max(width, height) / cells || 1;
  const grid = new Map<number, number[]>();
  for (const t of triangles) {
    let [u0, v0, u1, v1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let corner = 0; corner < 3; corner++) {
      u0 = Math.min(u0, flat[6 * t + 2 * corner]);
      u1 = Math.max(u1, flat[6 * t + 2 * corner]);
      v0 = Math.min(v0, flat[6 * t + 2 * corner + 1]);
      v1 = Math.max(v1, flat[6 * t + 2 * corner + 1]);
    }
    for (let i = Math.floor((u0 - minU) / cellSize); i <= Math.floor((u1 - minU) / cellSize); i++) {
      for (let j = Math.floor((v0 - minV) / cellSize); j <= Math.floor((v1 - minV) / cellSize); j++) {
        const key = i * (cells + 2) + j;
        const members = grid.get(key);
        if (members) {
          for (const other of members) if (overlap(t, other, flat)) return true;
          members.push(t);
        } else {
          grid.set(key, [t]);
        }
      }
    }
  }
  return false;
}

/**
 * Whether two flat triangles overlap: they do unless a line along one of their edges separates
 * them (two shapes without dents that do not overlap always have such a line). A tiny margin lets
 * triangles that only touch, along a shared edge say, count as apart.
 */
function overlap(t1: number, t2: number, flat: Float64Array): boolean {
  for (const [t, other] of [
    [t1, t2],
    [t2, t1],
  ]) {
    for (let corner = 0; corner < 3; corner++) {
      const next = (corner + 1) % 3;
      // Across the edge from `corner` to `next`.
      const nu = -(flat[6 * t + 2 * next + 1] - flat[6 * t + 2 * corner + 1]);
      const nv = flat[6 * t + 2 * next] - flat[6 * t + 2 * corner];
      const margin = 1e-9 * Math.hypot(nu, nv);
      const [min1, max1] = spread(t, nu, nv, flat);
      const [min2, max2] = spread(other, nu, nv, flat);
      if (max1 <= min2 + margin || max2 <= min1 + margin) return false;
    }
  }
  return true;
}

/** How far a flat triangle reaches along a direction, at least and at most. */
function spread(t: number, nu: number, nv: number, flat: Float64Array): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let corner = 0; corner < 3; corner++) {
    const d = flat[6 * t + 2 * corner] * nu + flat[6 * t + 2 * corner + 1] * nv;
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return [min, max];
}

function extentOf(triangles: number[], flat: Float64Array): Chart {
  let [minU, minV, maxU, maxV] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const t of triangles) {
    for (let corner = 0; corner < 3; corner++) {
      minU = Math.min(minU, flat[6 * t + 2 * corner]);
      maxU = Math.max(maxU, flat[6 * t + 2 * corner]);
      minV = Math.min(minV, flat[6 * t + 2 * corner + 1]);
      maxV = Math.max(maxV, flat[6 * t + 2 * corner + 1]);
    }
  }
  return { triangles, minU, minV, width: maxU - minU, height: maxV - minV, x: 0, y: 0 };
}

/**
 * Places the charts in rows, tallest first, `gap` apart and from the edges, and returns the side
 * of the square they fit in. Tries a few row widths, and keeps the one that makes the smallest.
 */
function pack(charts: Chart[], gap: number): number {
  const order = [...charts].sort((a, b) => b.height - a.height);
  const area = charts.reduce((sum, c) => sum + (c.width + gap) * (c.height + gap), 0);
  const widest = Math.max(...charts.map((c) => c.width)) + 2 * gap;
  let best = Infinity;
  let bestWidth = 0;
  for (let stretch = 1; stretch <= 1.6; stretch += 0.05) {
    const side = rows(order, gap, Math.max(widest, Math.sqrt(area) * stretch), false);
    if (side < best) {
      best = side;
      bestWidth = Math.max(widest, Math.sqrt(area) * stretch);
    }
  }
  return rows(order, gap, bestWidth, true);
}

/** Lays the charts in rows no wider than `width`; places them only when `place` is true. Returns the side of the square around them. */
function rows(order: Chart[], gap: number, width: number, place: boolean): number {
  let x = gap;
  let y = gap;
  let rowHeight = 0;
  let right = 0;
  for (const chart of order) {
    if (x > gap && x + chart.width + gap > width) {
      x = gap;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    if (place) {
      chart.x = x;
      chart.y = y;
    }
    x += chart.width + gap;
    right = Math.max(right, x);
    rowHeight = Math.max(rowHeight, chart.height);
  }
  return Math.max(right, y + rowHeight + gap);
}
