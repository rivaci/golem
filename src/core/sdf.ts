import type { Axis, Vec3 } from './vec3';

// Signed distance functions: negative inside a shape, zero on its surface, positive outside.
// They take loose coordinates rather than a Vec3 because they run millions of times per mesh.

export function sdSphere(x: number, y: number, z: number, center: Vec3, radius: number): number {
  const dx = x - center[0];
  const dy = y - center[1];
  const dz = z - center[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - radius;
}

/**
 * A capsule from a to b whose radius goes from `ra` at a to `rb` at b: the smallest shape that
 * wraps a sphere of radius ra around a and a sphere of radius rb around b. Its side is a cone
 * that touches both spheres; with equal radii it is a cylinder, and the capsule a plain one.
 */
export function sdCapsule(x: number, y: number, z: number, a: Vec3, b: Vec3, ra: number, rb: number): number {
  const pax = x - a[0];
  const pay = y - a[1];
  const paz = z - a[2];
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const lengthSq = bax * bax + bay * bay + baz * baz;
  const dot = pax * bax + pay * bay + paz * baz;
  if (ra === rb) {
    // Equal radii, the usual case and the fastest: the distance to the segment, less the radius.
    let t = lengthSq > 0 ? dot / lengthSq : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = pax - bax * t;
    const dy = pay - bay * t;
    const dz = paz - baz * t;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - ra;
  }
  const length = Math.sqrt(lengthSq);
  const toASq = pax * pax + pay * pay + paz * paz;
  // When one sphere holds the other, the capsule is that sphere.
  if (length <= Math.abs(ra - rb)) return ra > rb ? Math.sqrt(toASq) - ra : distanceTo(x, y, z, b) - rb;
  // Work in the plane through the axis and the point: how far the point is along the axis from a,
  // and how far it is from the axis.
  const along = dot / length;
  const across = Math.sqrt(Math.max(toASq - along * along, 0));
  // The side leans in by the difference of radii over the length; (sin, cos) is its outward normal.
  const sin = (ra - rb) / length;
  const cos = Math.sqrt(1 - sin * sin);
  // How far the point is along the side, from where the side touches sphere a. Beyond either
  // end of the side, the closest surface is that end's sphere.
  const side = along * cos - across * sin;
  if (side <= 0) return Math.sqrt(toASq) - ra;
  if (side >= length * cos) return distanceTo(x, y, z, b) - rb;
  return along * sin + across * cos - ra;
}

function distanceTo(x: number, y: number, z: number, p: Vec3): number {
  const dx = x - p[0];
  const dy = y - p[1];
  const dz = z - p[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * An ellipsoid aligned with the axes, with half-widths `radii` along X, Y and Z. The distance to
 * an ellipsoid has no closed form: this is the field |p / radii| - 1 divided by the length of its
 * gradient, which is zero on the surface, exact along the axes and close to the true distance
 * near the surface, where meshing and blending need it.
 */
export function sdEllipsoid(x: number, y: number, z: number, center: Vec3, radii: Vec3): number {
  const [rx, ry, rz] = radii;
  const px = x - center[0];
  const py = y - center[1];
  const pz = z - center[2];
  const k0 = Math.sqrt((px * px) / (rx * rx) + (py * py) / (ry * ry) + (pz * pz) / (rz * rz));
  const k1 = Math.sqrt((px * px) / (rx * rx * rx * rx) + (py * py) / (ry * ry * ry * ry) + (pz * pz) / (rz * rz * rz * rz));
  // At the center the gradient vanishes: the deepest point is as far from the surface as the smallest radius.
  return k1 > 0 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz);
}

/**
 * A box aligned with the axes, `size` wide, high and deep, whose edges and corners are rounded
 * with a radius of `rounding` (never more than half its smallest side). The faces stay in place.
 */
export function sdBox(x: number, y: number, z: number, center: Vec3, size: Vec3, rounding: number): number {
  const hx = size[0] / 2;
  const hy = size[1] / 2;
  const hz = size[2] / 2;
  const r = Math.min(rounding, hx, hy, hz);
  // Distances to the faces of the box shrunk by r, which is then grown back by r with round edges.
  const qx = Math.abs(x - center[0]) - hx + r;
  const qy = Math.abs(y - center[1]) - hy + r;
  const qz = Math.abs(z - center[2]) - hz + r;
  const ox = qx > 0 ? qx : 0;
  const oy = qy > 0 ? qy : 0;
  const oz = qz > 0 ? qz : 0;
  const outside = Math.sqrt(ox * ox + oy * oy + oz * oz);
  const inside = Math.min(Math.max(qx, qy, qz), 0);
  return outside + inside - r;
}

/**
 * A torus whose hole runs along `axis`: every point within `tube` of a circle of `radius`
 * around `center`, in the plane across the axis.
 */
export function sdTorus(
  x: number,
  y: number,
  z: number,
  center: Vec3,
  axis: Axis,
  radius: number,
  tube: number,
): number {
  const px = x - center[0];
  const py = y - center[1];
  const pz = z - center[2];
  // How far the point is along the axis, and how far from it.
  let along: number;
  let across: number;
  if (axis === 'x') {
    along = px;
    across = Math.sqrt(py * py + pz * pz);
  } else if (axis === 'y') {
    along = py;
    across = Math.sqrt(px * px + pz * pz);
  } else {
    along = pz;
    across = Math.sqrt(px * px + py * py);
  }
  const ring = across - radius;
  return Math.sqrt(ring * ring + along * along) - tube;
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

/**
 * How much of smoothMin(a, b, k) comes from b, from 0 to 1: half where a and b are equal, none
 * (or all) once they are k apart. It eases in and out across the band, so that what is blended
 * with it, such as colors, shows no edge.
 */
export function smoothMinMix(a: number, b: number, k: number): number {
  const h = k > 0 ? Math.max(k - Math.abs(a - b), 0) / k : 0;
  const m = h * h * 0.5;
  return a < b ? m : 1 - m;
}

/**
 * Smooth maximum, the other side of smoothMin: never below max(a, b), nor more than k / 4 above
 * it. smoothMax(d, -c, k) carves the shape at distance c out of the one at distance d, with a
 * rounded rim k wide.
 */
export function smoothMax(a: number, b: number, k: number): number {
  return -smoothMin(-a, -b, k);
}
