import type { Character, Shape } from './character';
import { sdCapsule, sdSphere, smoothMin } from './sdf';
import { mirrorX, type Vec3 } from './vec3';

export type ScalarField = (x: number, y: number, z: number) => number;

export interface Box {
  min: Vec3;
  max: Vec3;
}

/** A shape actually placed in space: a part, or the mirrored copy of a part. */
interface Primitive {
  partId: string;
  shape: Shape;
  blend: number;
}

/**
 * The whole character as one signed distance field: the parts, in list order, each melted
 * into the previous ones with its own blend. Also returns a box that contains the surface,
 * or null when there is nothing to show.
 */
export function compileField(character: Character): { field: ScalarField; bounds: Box | null } {
  const prims = primitives(character);
  if (prims.length === 0) return { field: () => Infinity, bounds: null };
  const field: ScalarField = (x, y, z) => {
    let d = shapeDistance(prims[0].shape, x, y, z);
    for (let i = 1; i < prims.length; i++) {
      d = smoothMin(d, shapeDistance(prims[i].shape, x, y, z), prims[i].blend);
    }
    return d;
  };
  return { field, bounds: boundsOf(prims) };
}

/** The part whose surface is closest to a point: used to pick a part by clicking on the mesh. */
export function partAt(character: Character, point: Vec3): string | null {
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const prim of primitives(character)) {
    const d = shapeDistance(prim.shape, point[0], point[1], point[2]);
    if (d < bestDistance) {
      bestDistance = d;
      best = prim.partId;
    }
  }
  return best;
}

export function shapeDistance(shape: Shape, x: number, y: number, z: number): number {
  return shape.kind === 'sphere'
    ? sdSphere(x, y, z, shape.center, shape.radius)
    : sdCapsule(x, y, z, shape.a, shape.b, shape.radius);
}

function primitives(character: Character): Primitive[] {
  const out: Primitive[] = [];
  for (const part of character.parts) {
    out.push({ partId: part.id, shape: part.shape, blend: part.blend });
    // A part sitting on the mirror plane would only blend into its own copy and swell.
    if (part.mirror && !onMirrorPlane(part.shape)) {
      out.push({ partId: part.id, shape: mirrorShape(part.shape), blend: part.blend });
    }
  }
  return out;
}

function mirrorShape(shape: Shape): Shape {
  return shape.kind === 'sphere'
    ? { ...shape, center: mirrorX(shape.center) }
    : { ...shape, a: mirrorX(shape.a), b: mirrorX(shape.b) };
}

function onMirrorPlane(shape: Shape): boolean {
  return shape.kind === 'sphere' ? shape.center[0] === 0 : shape.a[0] === 0 && shape.b[0] === 0;
}

function boundsOf(prims: Primitive[]): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let bulge = 0;
  for (const { shape, blend } of prims) {
    const points = shape.kind === 'sphere' ? [shape.center] : [shape.a, shape.b];
    for (const p of points) {
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], p[i] - shape.radius);
        max[i] = Math.max(max[i], p[i] + shape.radius);
      }
    }
    bulge = Math.max(bulge, blend / 4); // see smoothMin
  }
  for (let i = 0; i < 3; i++) {
    min[i] -= bulge;
    max[i] += bulge;
  }
  return { min, max };
}
