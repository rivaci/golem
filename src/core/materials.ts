/**
 * How a surface reflects light, as glTF and Three.js describe it: `roughness` from 0 (a mirror) to 1
 * (fully matte), and `metalness` from 0 (clay, stone, skin) to 1 (metal, which tints its
 * reflections with its color).
 */
export interface Material {
  roughness: number;
  metalness: number;
}

/** Ready-made materials. Each sets a part's roughness and metalness, and leaves its color as it is. */
export const MATERIAL_PRESETS: readonly (Material & { name: string })[] = [
  { name: 'Clay', roughness: 0.85, metalness: 0 },
  { name: 'Stone', roughness: 0.65, metalness: 0 },
  { name: 'Metal', roughness: 0.3, metalness: 1 },
  { name: 'Skin', roughness: 0.45, metalness: 0 },
];

/** The material of a new part: clay. */
export const DEFAULT_MATERIAL: Material = { roughness: 0.85, metalness: 0 };

/** The name of the preset a material matches exactly, or null. */
export function presetName(material: Material): string | null {
  const preset = MATERIAL_PRESETS.find((p) => p.roughness === material.roughness && p.metalness === material.metalness);
  return preset ? preset.name : null;
}
