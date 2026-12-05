import type { Surface } from '../src/core/mesher';

export function triangleCount(mesh: Surface): number {
  return mesh.indices.length / 3;
}

/**
 * True when the mesh is closed and consistently oriented: every edge is shared by exactly
 * two triangles, which run along it in opposite directions.
 */
export function isClosed(mesh: Surface): boolean {
  const directed = new Set<string>();
  const { indices } = mesh;
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const key = `${indices[t + e]}>${indices[t + ((e + 1) % 3)]}`;
      if (directed.has(key)) return false;
      directed.add(key);
    }
  }
  for (const key of directed) {
    const [from, to] = key.split('>');
    if (!directed.has(`${to}>${from}`)) return false;
  }
  return true;
}

/**
 * True when the mesh is a clean manifold, as 3D printing needs: closed and consistently oriented
 * (see isClosed), and every vertex surrounded by a single fan of triangles, rather than two surfaces
 * touching at that vertex.
 */
export function isManifold(mesh: Surface): boolean {
  if (!isClosed(mesh)) return false;
  // Around each vertex, each of its triangles leads from one neighbor to the next.
  const next = new Map<number, Map<number, number>>();
  const { indices } = mesh;
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const vertex = indices[t + e];
      if (!next.has(vertex)) next.set(vertex, new Map());
      next.get(vertex)!.set(indices[t + ((e + 1) % 3)], indices[t + ((e + 2) % 3)]);
    }
  }
  for (const fan of next.values()) {
    // Going round from one neighbor must pass every triangle before coming back.
    const start = fan.keys().next().value!;
    let steps = 0;
    let at = start;
    do {
      at = fan.get(at)!;
      steps++;
    } while (at !== start && steps <= fan.size);
    if (steps !== fan.size) return false;
  }
  return true;
}

/** The enclosed volume, positive when the triangles face outwards. */
export function volume(mesh: Surface): number {
  const { positions: p, indices } = mesh;
  let sum = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
    // a · (b × c)
    sum +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) +
      p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return sum / 6;
}

/** The number of separate pieces in the mesh. */
export function pieceCount(mesh: Surface): number {
  const parent = Array.from({ length: mesh.positions.length / 3 }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const root = find(mesh.indices[t]);
    parent[find(mesh.indices[t + 1])] = root;
    parent[find(mesh.indices[t + 2])] = root;
  }
  const used = new Set<number>();
  for (const i of mesh.indices) used.add(find(i));
  return used.size;
}
