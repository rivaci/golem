import type { Character } from './character';
import { srgbByte } from './color';
import { painterOf } from './mesher';
import type { RgbImage } from './png';
import { DEFAULT_LAYOUT, triangleFrame, type TextureLayout, type UnwrappedMesh } from './unwrap';
import { cross, scale, type Vec3 } from './vec3';

/** The textures baked for an unwrapped mesh: its colors, in sRGB, and the patterns' relief. */
export interface BakedTextures {
  color: RgbImage;
  /**
   * The relief as a normal map: each texel's normal, tilted by the relief, in the directions of the
   * mesh's tangents (see UnwrappedMesh.tangents), from 0 to 255 for -1 to 1. Null when no pattern
   * has any relief.
   */
  normal: RgbImage | null;
}

/**
 * Bakes the character's colors into the texture of its unwrapped mesh. Each texel whose center a
 * triangle covers takes the color of the point of the triangle it stands for: the parts' own colors
 * there, patterns included, so that they show finer than the mesh's vertices, mixed by how much each
 * part makes the surface at the triangle's corners. Those weights change slowly, and working them
 * out again at each texel would take most of the time. The texel also takes the height the patterns'
 * relief gives the surface there; the normal map tilts each texel's normal by how fast that height
 * changes from its neighbors, as the 3D view does from one pixel to the next. The charts then spread
 * their edges over the gutter around them, so that a viewer that blends texels, or shrinks the
 * texture, does not bring the background into them; the texels left take the average.
 */
export function bakeTextures(character: Character, mesh: UnwrappedMesh, layout: TextureLayout = DEFAULT_LAYOUT): BakedTextures {
  const { size } = layout;
  const { parts, weigh, mix } = painterOf(character);
  const n = parts.length;
  const { uvs, positions: p, indices } = mesh;
  const vertexWeights = new Float32Array((p.length / 3) * n);
  for (let v = 0; v < p.length / 3; v++) vertexWeights.set(weigh(p[3 * v], p[3 * v + 1], p[3 * v + 2]), v * n);
  const weights = new Float32Array(n);
  const pixels = new Uint8Array(size * size * 3);
  const filled = new Uint8Array(size * size);
  // For the relief: each texel's height, and its triangle (from 1) with the shares of its first two corners.
  const relief = parts.some((part) => part.pattern && part.pattern.relief > 0);
  const heights = new Float32Array(relief ? size * size : 0);
  const triangleOf = new Int32Array(relief ? size * size : 0);
  const shares = new Float32Array(relief ? 2 * size * size : 0);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const [ax, ay, bx, by, cx, cy] = [uvs[2 * a], uvs[2 * a + 1], uvs[2 * b], uvs[2 * b + 1], uvs[2 * c], uvs[2 * c + 1]].map(
      (value) => value * size,
    );
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (area === 0) continue;
    // The texels whose centers, at half a texel past whole numbers, lie in the triangle's bounds.
    const x0 = Math.max(Math.ceil(Math.min(ax, bx, cx) - 0.5), 0);
    const x1 = Math.min(Math.floor(Math.max(ax, bx, cx) - 0.5), size - 1);
    const y0 = Math.max(Math.ceil(Math.min(ay, by, cy) - 0.5), 0);
    const y1 = Math.min(Math.floor(Math.max(ay, by, cy) - 0.5), size - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        // How much of each corner the center takes: all three from 0 to 1 inside the triangle.
        const wa = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
        const wb = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
        const wc = 1 - wa - wb;
        if (wa < -EDGE || wb < -EDGE || wc < -EDGE) continue;
        for (let i = 0; i < n; i++) weights[i] = wa * vertexWeights[a * n + i] + wb * vertexWeights[b * n + i] + wc * vertexWeights[c * n + i];
        const { color, height } = mix(
          weights,
          wa * p[3 * a] + wb * p[3 * b] + wc * p[3 * c],
          wa * p[3 * a + 1] + wb * p[3 * b + 1] + wc * p[3 * c + 1],
          wa * p[3 * a + 2] + wb * p[3 * b + 2] + wc * p[3 * c + 2],
        );
        const texel = y * size + x;
        for (let k = 0; k < 3; k++) pixels[3 * texel + k] = srgbByte(color[k]);
        filled[texel] = 1;
        if (!relief) continue;
        heights[texel] = height;
        triangleOf[texel] = t / 3 + 1;
        shares.set([wa, wb], 2 * texel);
      }
    }
  }
  const normal = relief ? bakeNormals(mesh, size, filled, heights, triangleOf, shares) : null;
  if (normal) spreadIntoGutter(normal, filled.slice(), size, layout.gutter);
  spreadIntoGutter(pixels, filled, size, layout.gutter);
  return { color: { width: size, height: size, pixels }, normal: normal && { width: size, height: size, pixels: normal } };
}

/**
 * The normal map of the texels that triangles cover (see BakedTextures.normal), from their heights.
 * A height that changes along the surface tilts the normal against the slope, as a surface raised
 * by that height would be.
 */
function bakeNormals(
  mesh: UnwrappedMesh,
  size: number,
  filled: Uint8Array,
  heights: Float32Array,
  triangleOf: Int32Array,
  shares: Float32Array,
): Uint8Array {
  const pixels = new Uint8Array(size * size * 3);
  const { normals, tangents, indices } = mesh;
  // Each vertex's bitangent, as a viewer works it out from its normal and tangent.
  const bitangents = new Float32Array(normals.length);
  for (let v = 0; v < normals.length / 3; v++) {
    const n: Vec3 = [normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]];
    bitangents.set(scale(cross(n, [tangents[4 * v], tangents[4 * v + 1], tangents[4 * v + 2]]), tangents[4 * v + 3]), 3 * v);
  }
  // Each triangle's dP/du then dP/dv (see triangleFrame), zero for a triangle flat in the texture.
  const frames = new Float64Array(indices.length * 2);
  for (let t = 0; t < indices.length / 3; t++) {
    const frame = triangleFrame(mesh, t);
    if (frame) frames.set([...frame[0], ...frame[1]], 6 * t);
  }
  /** How fast the height changes from texel `at` towards `step`, per texel, from whichever neighbors are covered too. */
  const slope = (at: number, step: number, hasBefore: boolean, hasAfter: boolean) => {
    const [before, after] = [hasBefore && filled[at - step], hasAfter && filled[at + step]];
    if (before && after) return (heights[at + step] - heights[at - step]) / 2;
    if (after) return heights[at + step] - heights[at];
    if (before) return heights[at] - heights[at - step];
    return 0;
  };
  // Worked out with plain numbers rather than vectors: this runs for every texel.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * size + x;
      if (!filled[at]) continue;
      const t = triangleOf[at] - 1;
      const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
      const sa = shares[2 * at];
      const sb = shares[2 * at + 1];
      const sc = 1 - sa - sb;
      // The texel's normal, tangent and bitangent, blended from its corners as a viewer blends them.
      const blend = (values: Float32Array, stride: number, k: number) =>
        sa * values[stride * a + k] + sb * values[stride * b + k] + sc * values[stride * c + k];
      let [nx, ny, nz] = [blend(normals, 3, 0), blend(normals, 3, 1), blend(normals, 3, 2)];
      let [tx, ty, tz] = [blend(tangents, 4, 0), blend(tangents, 4, 1), blend(tangents, 4, 2)];
      let [bx, by, bz] = [blend(bitangents, 3, 0), blend(bitangents, 3, 1), blend(bitangents, 3, 2)];
      let length = Math.hypot(nx, ny, nz);
      [nx, ny, nz] = [nx / length, ny / length, nz / length];
      length = Math.hypot(tx, ty, tz);
      [tx, ty, tz] = [tx / length, ty / length, tz / length];
      length = Math.hypot(bx, by, bz);
      [bx, by, bz] = [bx / length, by / length, bz / length];
      // The height's slope per unit of u and v, and the vector along the surface that climbs by
      // that much for each step along dP/du and dP/dv: the normal tilts against it.
      const hu = slope(at, 1, x > 0, x < size - 1) * size;
      const hv = slope(at, size, y > 0, y < size - 1) * size;
      let [mx, my, mz] = [nx, ny, nz];
      const f = 6 * t;
      const [ux, uy, uz, vx, vy, vz] = [frames[f], frames[f + 1], frames[f + 2], frames[f + 3], frames[f + 4], frames[f + 5]];
      // n · (dP/du × dP/dv)
      const d = nx * (uy * vz - uz * vy) + ny * (uz * vx - ux * vz) + nz * (ux * vy - uy * vx);
      if ((hu !== 0 || hv !== 0) && d !== 0) {
        // (hu (dP/dv × n) + hv (n × dP/du)) / d
        const gx = (hu * (vy * nz - vz * ny) + hv * (ny * uz - nz * uy)) / d;
        const gy = (hu * (vz * nx - vx * nz) + hv * (nz * ux - nx * uz)) / d;
        const gz = (hu * (vx * ny - vy * nx) + hv * (nx * uy - ny * ux)) / d;
        [mx, my, mz] = [nx - gx, ny - gy, nz - gz];
        length = Math.hypot(mx, my, mz);
        [mx, my, mz] = [mx / length, my / length, mz / length];
      }
      // The amounts of tangent, bitangent and normal that add up to the tilted normal, by Cramer's
      // rule. Blended from the corners, they are not quite square to each other, and a viewer adds
      // them up as they are.
      const [px, py, pz] = [by * nz - bz * ny, bz * nx - bx * nz, bx * ny - by * nx]; // bitangent × normal
      const [qx, qy, qz] = [ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx]; // normal × tangent
      const [rx, ry, rz] = [ty * bz - tz * by, tz * bx - tx * bz, tx * by - ty * bx]; // tangent × bitangent
      const det = tx * px + ty * py + tz * pz;
      let [ex, ey, ez] = [(mx * px + my * py + mz * pz) / det, (mx * qx + my * qy + mz * qz) / det, (mx * rx + my * ry + mz * rz) / det];
      length = Math.hypot(ex, ey, ez);
      [ex, ey, ez] = [ex / length, ey / length, ez / length];
      pixels[3 * at] = Math.round((ex * 0.5 + 0.5) * 255);
      pixels[3 * at + 1] = Math.round((ey * 0.5 + 0.5) * 255);
      pixels[3 * at + 2] = Math.round((ez * 0.5 + 0.5) * 255);
    }
  }
  return pixels;
}

/** How far outside a triangle a texel center may lie and still count, so that no rounding leaves a hole along a shared edge. */
const EDGE = 1e-9;

/**
 * Grows the filled texels by one texel `passes` times, each new texel taking the average of the
 * filled ones around it, then gives the texels still empty the average of all the others.
 */
function spreadIntoGutter(pixels: Uint8Array, filled: Uint8Array, size: number, passes: number): void {
  for (let pass = 0; pass < passes; pass++) {
    const grown: number[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const texel = y * size + x;
        if (filled[texel]) continue;
        let [r, g, b, count] = [0, 0, 0, 0];
        for (let ny = Math.max(y - 1, 0); ny <= Math.min(y + 1, size - 1); ny++) {
          for (let nx = Math.max(x - 1, 0); nx <= Math.min(x + 1, size - 1); nx++) {
            const neighbor = ny * size + nx;
            if (!filled[neighbor]) continue;
            r += pixels[3 * neighbor];
            g += pixels[3 * neighbor + 1];
            b += pixels[3 * neighbor + 2];
            count++;
          }
        }
        if (count === 0) continue;
        pixels[3 * texel] = Math.round(r / count);
        pixels[3 * texel + 1] = Math.round(g / count);
        pixels[3 * texel + 2] = Math.round(b / count);
        grown.push(texel);
      }
    }
    for (const texel of grown) filled[texel] = 1;
  }
  let [r, g, b, count] = [0, 0, 0, 0];
  for (let texel = 0; texel < filled.length; texel++) {
    if (!filled[texel]) continue;
    r += pixels[3 * texel];
    g += pixels[3 * texel + 1];
    b += pixels[3 * texel + 2];
    count++;
  }
  if (count === 0) return;
  const average = [r, g, b].map((sum) => Math.round(sum / count));
  for (let texel = 0; texel < filled.length; texel++) {
    if (!filled[texel]) pixels.set(average, 3 * texel);
  }
}
