import type { Shape } from './character';
import type { Vec3 } from './vec3';

/** A point of a shape that can be dragged: a capsule's middle or one of its ends, or the center of any other shape. */
export type HandleKey = 'center' | 'middle' | 'a' | 'b';

export function handlesOf(shape: Shape): Partial<Record<HandleKey, Vec3>> {
  if (shape.kind !== 'capsule') return { center: shape.center };
  const { a, b } = shape;
  return { middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], a, b };
}

/** The shape once one of its handles is moved to `to`. Moving a capsule's middle moves the whole capsule. */
export function moveHandle(shape: Shape, key: HandleKey, to: Vec3): Shape {
  const p: Vec3 = [to[0], to[1], to[2]];
  if (shape.kind !== 'capsule') {
    if (key !== 'center') throw new Error(`The ${shape.kind} has no "${key}" handle.`);
    return { ...shape, center: p };
  }
  switch (key) {
    case 'a':
      return { ...shape, a: p };
    case 'b':
      return { ...shape, b: p };
    case 'middle': {
      const { a, b } = shape;
      const d = [p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2, p[2] - (a[2] + b[2]) / 2];
      return { ...shape, a: [a[0] + d[0], a[1] + d[1], a[2] + d[2]], b: [b[0] + d[0], b[1] + d[1], b[2] + d[2]] };
    }
    default:
      throw new Error(`A capsule has no "${key}" handle.`);
  }
}
