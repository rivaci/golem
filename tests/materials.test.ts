import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL, MATERIAL_PRESETS, presetName } from '../src/core/materials';

describe('material presets', () => {
  it('names the preset a material matches', () => {
    for (const { name, roughness, metalness } of MATERIAL_PRESETS) expect(presetName({ roughness, metalness })).toBe(name);
  });

  it('names no preset for a material in between', () => {
    expect(presetName({ roughness: 0.5, metalness: 0.5 })).toBeNull();
  });

  it('starts new parts in clay', () => {
    expect(presetName(DEFAULT_MATERIAL)).toBe('Clay');
  });

  it('keeps every value from 0 to 1', () => {
    for (const { roughness, metalness } of MATERIAL_PRESETS) {
      for (const value of [roughness, metalness]) expect(value >= 0 && value <= 1).toBe(true);
    }
  });
});
