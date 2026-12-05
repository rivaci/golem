import type { Character, Shape } from './character';
import { sdBox, sdCapsule, sdEllipsoid, sdSphere, sdTorus, smoothMax, smoothMin, smoothMinMix } from './sdf';
import { mirrorX, type Vec3 } from './vec3';

export type ScalarField = (x: number, y: number, z: number) => number;

export interface Box {
  min: Vec3;
  max: Vec3;
}

/** A part placed in space: its shape and, for a mirrored part, the mirrored copy of that shape. */
interface Primitive {
  partId: string;
  locked: boolean;
  shape: Shape;
  blend: number;
  carve: boolean;
  copy: Shape | null;
  /** How wide the part melts into its own copy (see limitCopyBlend). */
  copyBlend: number;
}

/** A character's field, ready to be sampled. */
export interface CompiledField {
  field: ScalarField;
  /** A box that contains the surface, or null when there is nothing to show. */
  bounds: Box | null;
  /** The visible parts, in list order: the order of the weights `weigh` gives. */
  partIds: string[];
  /**
   * The field at a point, and how much each visible part makes it there: weights from 0 to 1 that
   * add up to 1, or are all 0 where no part adds to the surface. Across a blend, they ease from one
   * part to the next; a hollow belongs to the part that carves it.
   */
  weigh(x: number, y: number, z: number): { distance: number; weights: number[] };
}

/**
 * The whole character as one signed distance field: the visible parts, in list order, each melted
 * into the previous ones with its own blend, or carved out of them (a mirrored part is first melted
 * into its copy).
 */
export function compileField(character: Character): CompiledField {
  const prims = primitives(character);
  const partIds = prims.map((prim) => prim.partId);
  // The same steps as `field` below, which leaves the weights out to mesh faster.
  const weigh = (x: number, y: number, z: number) => {
    const weights = new Array<number>(prims.length).fill(0);
    let d = Infinity;
    for (let i = 0; i < prims.length; i++) {
      const prim = prims[i];
      const distance = primitiveDistance(prim, x, y, z);
      // This part's share of the result; the parts before it keep the rest, in proportion.
      let share: number;
      if (prim.carve) {
        share = smoothMinMix(-d, distance, prim.blend); // see smoothMax
        d = smoothMax(d, -distance, prim.blend);
      } else {
        share = smoothMinMix(d, distance, prim.blend);
        d = smoothMin(d, distance, prim.blend);
      }
      for (let j = 0; j < i; j++) weights[j] *= 1 - share;
      weights[i] = share;
    }
    return { distance: d, weights };
  };
  // Carving only takes away: the surface lies within the parts that add, and there is none without them.
  const adding = prims.filter((prim) => !prim.carve);
  if (adding.length === 0) return { field: () => Infinity, bounds: null, partIds, weigh };
  const field: ScalarField = (x, y, z) => {
    let d = Infinity;
    for (let i = 0; i < prims.length; i++) {
      const prim = prims[i];
      const distance = primitiveDistance(prim, x, y, z);
      d = prim.carve ? smoothMax(d, -distance, prim.blend) : smoothMin(d, distance, prim.blend);
    }
    return d;
  };
  return { field, bounds: boundsOf(adding), partIds, weigh };
}

/**
 * The visible part whose surface is closest to a point: used to pick a part by clicking on the
 * mesh. A click on a locked part picks nothing.
 */
export function partAt(character: Character, point: Vec3): string | null {
  let best: Primitive | null = null;
  let bestDistance = Infinity;
  for (const prim of primitives(character)) {
    for (const shape of shapesOf(prim)) {
      // Measured either side of the surface: a hollow lies inside the part it is carved out of.
      const d = Math.abs(shapeDistance(shape, point[0], point[1], point[2]));
      if (d < bestDistance) {
        bestDistance = d;
        best = prim;
      }
    }
  }
  return best && !best.locked ? best.partId : null;
}

export function shapeDistance(shape: Shape, x: number, y: number, z: number): number {
  switch (shape.kind) {
    case 'sphere':
      return sdSphere(x, y, z, shape.center, shape.radius);
    case 'capsule':
      return sdCapsule(x, y, z, shape.a, shape.b, shape.radius, shape.radiusB);
    case 'ellipsoid':
      return sdEllipsoid(x, y, z, shape.center, shape.radii);
    case 'box':
      return sdBox(x, y, z, shape.center, shape.size, shape.rounding);
    case 'torus':
      return sdTorus(x, y, z, shape.center, shape.axis, shape.radius, shape.tube);
  }
}

function primitiveDistance(prim: Primitive, x: number, y: number, z: number): number {
  const d = shapeDistance(prim.shape, x, y, z);
  return prim.copy ? smoothMin(d, shapeDistance(prim.copy, x, y, z), prim.copyBlend) : d;
}

function shapesOf(prim: Primitive): Shape[] {
  return prim.copy ? [prim.shape, prim.copy] : [prim.shape];
}

/** The visible parts, placed in space. */
function primitives(character: Character): Primitive[] {
  return character.parts
    .filter((part) => !part.hidden)
    .map((part) => {
      // A part sitting on the mirror plane is its own copy.
      const copy = part.mirror && !onMirrorPlane(part.shape) ? mirrorShape(part.shape) : null;
      const copyBlend = copy ? limitCopyBlend(part.shape, part.blend) : 0;
      return {
        partId: part.id,
        locked: part.locked,
        shape: part.shape,
        blend: part.blend,
        carve: part.carve,
        copy,
        copyBlend,
      };
    });
}

/**
 * How wide a mirrored part melts into its own copy: its blend, but no more than the gap
 * between the two. Copies that nearly coincide would otherwise swell by up to blend / 4;
 * with this limit, the swelling fades away as the part nears the mirror plane.
 */
function limitCopyBlend(shape: Shape, blend: number): number {
  // No point of the copy is further than this from the part, and the other way round.
  const x = shape.kind === 'capsule' ? Math.max(Math.abs(shape.a[0]), Math.abs(shape.b[0])) : Math.abs(shape.center[0]);
  return Math.min(blend, 2 * x);
}

// Shapes placed by their center are aligned with the axes, so each is symmetric across the
// plane x = center x: mirroring it only moves its center.
function mirrorShape(shape: Shape): Shape {
  return shape.kind === 'capsule'
    ? { ...shape, a: mirrorX(shape.a), b: mirrorX(shape.b) }
    : { ...shape, center: mirrorX(shape.center) };
}

function onMirrorPlane(shape: Shape): boolean {
  return shape.kind === 'capsule' ? shape.a[0] === 0 && shape.b[0] === 0 : shape.center[0] === 0;
}

/** The smallest box around a shape. */
function shapeBox(shape: Shape): Box {
  if (shape.kind === 'capsule') {
    // The box around the two end spheres: the side between them stays inside it.
    const { a, b, radius, radiusB } = shape;
    return {
      min: [0, 1, 2].map((i) => Math.min(a[i] - radius, b[i] - radiusB)) as Vec3,
      max: [0, 1, 2].map((i) => Math.max(a[i] + radius, b[i] + radiusB)) as Vec3,
    };
  }
  const half = halfWidths(shape);
  return {
    min: [0, 1, 2].map((i) => shape.center[i] - half[i]) as Vec3,
    max: [0, 1, 2].map((i) => shape.center[i] + half[i]) as Vec3,
  };
}

/** How far a shape placed by its center reaches from it, along X, Y and Z. */
function halfWidths(shape: Exclude<Shape, { kind: 'capsule' }>): Vec3 {
  switch (shape.kind) {
    case 'sphere':
      return [shape.radius, shape.radius, shape.radius];
    case 'ellipsoid':
      return shape.radii;
    case 'box':
      return [shape.size[0] / 2, shape.size[1] / 2, shape.size[2] / 2];
    case 'torus': {
      const outer = shape.radius + shape.tube;
      return [
        shape.axis === 'x' ? shape.tube : outer,
        shape.axis === 'y' ? shape.tube : outer,
        shape.axis === 'z' ? shape.tube : outer,
      ];
    }
  }
}

function boundsOf(prims: Primitive[]): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let bulge = 0;
  for (const prim of prims) {
    for (const shape of shapesOf(prim)) {
      const box = shapeBox(shape);
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], box.min[i]);
        max[i] = Math.max(max[i], box.max[i]);
      }
    }
    bulge = Math.max(bulge, prim.blend / 4); // see smoothMin
  }
  for (let i = 0; i < 3; i++) {
    min[i] -= bulge;
    max[i] += bulge;
  }
  return { min, max };
}
