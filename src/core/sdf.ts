import type { Vec3 } from './vec3';

// Signed distance functions: negative inside a shape, zero on its surface, positive outside.
// They take loose coordinates rather than a Vec3 because they run millions of times per mesh.

export function sdSphere(x: number, y: number, z: number, center: Vec3, radius: number): number {
  const dx = x - center[0];
  const dy = y - center[1];
  const dz = z - center[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - radius;
}

/** A capsule is every point within `radius` of the segment [a, b]. */
export function sdCapsule(x: number, y: number, z: number, a: Vec3, b: Vec3, radius: number): number {
  const pax = x - a[0];
  const pay = y - a[1];
  const paz = z - a[2];
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const lengthSq = bax * bax + bay * bay + baz * baz;
  let t = lengthSq > 0 ? (pax * bax + pay * bay + paz * baz) / lengthSq : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = pax - bax * t;
  const dy = pay - bay * t;
  const dz = paz - baz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - radius;
}

/**
 * Smooth minimum of two distances (quadratic polynomial). With k = 0 it is the plain union;
 * with k > 0 the two shapes melt together over a band of width k. The result is never more
 * than k / 4 below min(a, b), which bounds how far a blend can bulge outwards.
 */
export function smoothMin(a: number, b: number, k: number): number {
  const m = a < b ? a : b;
  if (k <= 0) return m;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return m - h * h * k * 0.25;
}
