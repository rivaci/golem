import { describe, expect, it } from 'vitest';
import { bakeTexture } from '../src/core/bake';
import { addPart, createCharacter, updatePart, type Character, type Part } from '../src/core/character';
import { srgbByte } from '../src/core/color';
import { meshCharacter, paintOf } from '../src/core/mesher';
import { unwrap, type TextureLayout, type UnwrappedMesh } from '../src/core/unwrap';

const layout: TextureLayout = { size: 256, gutter: 4 };

function withParts(...changes: Partial<Part>[]): Character {
  let c = createCharacter();
  for (const change of changes) {
    const added = addPart(c, 'sphere');
    c = updatePart(added.character, added.id, change);
  }
  return c;
}

/**
 * For each texel whose center some triangle covers, that triangle and how much of each corner the
 * center takes. By default, only centers strictly inside, so that no texel on an edge depends on
 * rounding; a negative `margin` takes those on edges too.
 */
function texelPoints(m: UnwrappedMesh, size: number, margin = 1e-6): Map<number, { corners: number[]; weights: number[] }> {
  const points = new Map<number, { corners: number[]; weights: number[] }>();
  for (let t = 0; t < m.indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => m.indices[t + k]);
    const [a, b, c] = corners.map((v) => [m.uvs[2 * v] * size, m.uvs[2 * v + 1] * size]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area === 0) continue;
    for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y < Math.max(a[1], b[1], c[1]); y++) {
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x < Math.max(a[0], b[0], c[0]); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const wa = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
        const wb = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
        const weights = [wa, wb, 1 - wa - wb];
        if (weights.every((w) => w > margin)) points.set(y * size + x, { corners, weights });
      }
    }
  }
  return points;
}

/** A texel's color, as [r, g, b] bytes. */
function texel(pixels: Uint8Array, at: number): number[] {
  return [...pixels.subarray(3 * at, 3 * at + 3)];
}

/** How far apart two colors are, in bytes, on the channel where they differ most. */
function difference(a: number[], b: number[]): number {
  return Math.max(...a.map((byte, k) => Math.abs(byte - b[k])));
}

/** The point of the mesh, or the mixed vertex values, that a texel stands for. */
function interpolate(values: Float32Array, { corners, weights }: { corners: number[]; weights: number[] }): number[] {
  return [0, 1, 2].map((k) => corners.reduce((sum, v, i) => sum + weights[i] * values[3 * v + k], 0));
}

describe('bakeTexture', () => {
  it('paints each texel with the color of the point it stands for, finer than the vertices', () => {
    const ball: Partial<Part> = {
      shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 },
      color: '#c08040',
      pattern: { kind: 'stripes', color: '#203060', scale: 0.05, relief: 0.5 },
    };
    const character = withParts(ball);
    const mesh = unwrap(meshCharacter(character, 16), layout);
    const { pixels } = bakeTexture(character, mesh, layout);
    const paint = paintOf(character.parts[0]);
    const points = texelPoints(mesh, layout.size);
    expect(points.size).toBeGreaterThan(5000);
    // The colors at the vertices, which vertex colors could only blend.
    const corners = Float32Array.from({ length: mesh.positions.length }, (_, i) => {
      const v = Math.floor(i / 3);
      return paint(mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2])[i % 3];
    });
    let worst = 0;
    let unlikeVertices = 0;
    for (const [at, point] of points) {
      const [x, y, z] = interpolate(mesh.positions, point);
      const expected = paint(x, y, z).map(srgbByte);
      worst = Math.max(worst, difference(texel(pixels, at), expected));
      if (difference(expected, interpolate(corners, point).map(srgbByte)) > 20) unlikeVertices++;
    }
    expect(worst).toBeLessThanOrEqual(1);
    expect(unlikeVertices / points.size).toBeGreaterThan(0.2);
  });

  it('mixes the colors of the parts as the vertices do', () => {
    const character = withParts(
      { shape: { kind: 'sphere', center: [-0.25, 0, 0], radius: 0.35 }, color: '#d02020' },
      { shape: { kind: 'sphere', center: [0.25, 0, 0], radius: 0.35 }, color: '#2040d0', blend: 0.3 },
    );
    const mesh = unwrap(meshCharacter(character, 24), layout);
    const { pixels } = bakeTexture(character, mesh, layout);
    let worst = 0;
    for (const [at, point] of texelPoints(mesh, layout.size)) {
      worst = Math.max(worst, difference(texel(pixels, at), interpolate(mesh.colors, point).map(srgbByte)));
    }
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('spreads the charts into the gutter around them', () => {
    const character = withParts({
      shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 },
      color: '#c08040',
      pattern: { kind: 'cells', color: '#203060', scale: 0.1, relief: 0.5 },
    });
    const mesh = unwrap(meshCharacter(character, 16), layout);
    const { pixels } = bakeTexture(character, mesh, layout);
    const { size, gutter } = layout;
    const points = texelPoints(mesh, size, -1e-6);
    /** The covered texels within `reach` of a texel. */
    const coveredNear = (x: number, y: number, reach: number) => {
      const near: number[] = [];
      for (let ny = Math.max(y - reach, 0); ny <= Math.min(y + reach, size - 1); ny++) {
        for (let nx = Math.max(x - reach, 0); nx <= Math.min(x + reach, size - 1); nx++) {
          if (points.has(ny * size + nx)) near.push(ny * size + nx);
        }
      }
      return near;
    };
    let checked = 0;
    let outside = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (points.has(y * size + x) || coveredNear(x, y, gutter / 2).length === 0) continue;
        // A gutter texel takes its color from the chart texels around it, none from further away.
        const near = coveredNear(x, y, gutter + 2).map((at) => texel(pixels, at));
        const within = texel(pixels, y * size + x).every(
          (byte, k) => byte >= Math.min(...near.map((color) => color[k])) && byte <= Math.max(...near.map((color) => color[k])),
        );
        if (!within) outside++;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(outside).toBe(0);
  });

  it('fills the whole texture with a part of one color', () => {
    const character = withParts({ shape: { kind: 'sphere', center: [0, 0, 0], radius: 0.5 }, color: '#c08040' });
    const mesh = unwrap(meshCharacter(character, 16), layout);
    const { width, height, pixels } = bakeTexture(character, mesh, layout);
    expect([width, height]).toEqual([layout.size, layout.size]);
    expect(new Set(pixels.filter((_, i) => i % 3 === 0))).toEqual(new Set([0xc0]));
    expect(new Set(pixels.filter((_, i) => i % 3 === 1))).toEqual(new Set([0x80]));
    expect(new Set(pixels.filter((_, i) => i % 3 === 2))).toEqual(new Set([0x40]));
  });
});
