import type { Character } from './character';
import { srgbByte } from './color';
import { painterOf } from './mesher';
import type { RgbImage } from './png';
import { DEFAULT_LAYOUT, type TextureLayout, type UnwrappedMesh } from './unwrap';

/**
 * Bakes the character's colors into the texture of its unwrapped mesh. Each texel whose center a
 * triangle covers takes the color of the point of the triangle it stands for: the parts' own colors
 * there, patterns included, so that they show finer than the mesh's vertices, mixed by how much each
 * part makes the surface at the triangle's corners. Those weights change slowly, and working them
 * out again at each texel would take most of the time. The charts then spread their edges over the
 * gutter around them, so that a viewer that blends texels, or shrinks the texture, does not bring
 * the background into them; the texels left take the average color, for the smallest sizes.
 */
export function bakeTexture(character: Character, mesh: UnwrappedMesh, layout: TextureLayout = DEFAULT_LAYOUT): RgbImage {
  const { size } = layout;
  const { parts, weigh, mix } = painterOf(character);
  const n = parts.length;
  const { uvs, positions: p, indices } = mesh;
  const vertexWeights = new Float32Array((p.length / 3) * n);
  for (let v = 0; v < p.length / 3; v++) vertexWeights.set(weigh(p[3 * v], p[3 * v + 1], p[3 * v + 2]), v * n);
  const weights = new Float32Array(n);
  const pixels = new Uint8Array(size * size * 3);
  const filled = new Uint8Array(size * size);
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
        const color = mix(
          weights,
          wa * p[3 * a] + wb * p[3 * b] + wc * p[3 * c],
          wa * p[3 * a + 1] + wb * p[3 * b + 1] + wc * p[3 * c + 1],
          wa * p[3 * a + 2] + wb * p[3 * b + 2] + wc * p[3 * c + 2],
        );
        const texel = y * size + x;
        for (let k = 0; k < 3; k++) pixels[3 * texel + k] = srgbByte(color[k]);
        filled[texel] = 1;
      }
    }
  }
  spreadIntoGutter(pixels, filled, size, layout.gutter);
  return { width: size, height: size, pixels };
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
