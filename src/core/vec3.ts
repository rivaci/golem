/** A point or a direction in 3D space, as [x, y, z]. Y points up. */
export type Vec3 = [number, number, number];

export type Axis = 'x' | 'y' | 'z';

export function isVec3(value: unknown): value is Vec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

/** The point reflected across the X = 0 plane (left becomes right). */
export function mirrorX(v: Vec3): Vec3 {
  return [-v[0], v[1], v[2]];
}
