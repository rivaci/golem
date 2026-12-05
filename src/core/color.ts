import type { Vec3 } from './vec3';

/** Whether a value is a color as files and color pickers write it: `#rrggbb`, in sRGB. */
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * A `#rrggbb` color as red, green and blue in linear light, from 0 to 1: how glTF stores vertex
 * colors, and how colors mix as light does. Screens and color pickers use sRGB, which is not linear.
 */
export function linearRgb(hex: string): Vec3 {
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Vec3;
}
