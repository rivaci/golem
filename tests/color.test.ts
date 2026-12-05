import { describe, expect, it } from 'vitest';
import { isHexColor, linearRgb, shade } from '../src/core/color';

describe('isHexColor', () => {
  it('accepts #rrggbb, in small letters or capitals', () => {
    expect(isHexColor('#b59f86')).toBe(true);
    expect(isHexColor('#B59F86')).toBe(true);
  });

  it('refuses anything else', () => {
    for (const value of ['b59f86', '#b59f8', '#b59f866', '#f80', 'red', '#gggggg', 0xb59f86, null]) {
      expect(isHexColor(value)).toBe(false);
    }
  });
});

describe('linearRgb', () => {
  it('keeps black, white and the primaries as they are', () => {
    expect(linearRgb('#000000')).toEqual([0, 0, 0]);
    expect(linearRgb('#ffffff')).toEqual([1, 1, 1]);
    expect(linearRgb('#ff0000')).toEqual([1, 0, 0]);
    expect(linearRgb('#00ff00')).toEqual([0, 1, 0]);
    expect(linearRgb('#0000ff')).toEqual([0, 0, 1]);
  });

  it('turns the screen’s mid-grey into much less light', () => {
    // sRGB 128 / 255 is about 22% of white's light.
    for (const c of linearRgb('#808080')) expect(c).toBeCloseTo(0.21586, 5);
  });
});

describe('shade', () => {
  it('scales each channel, rounded, and stays a #rrggbb color', () => {
    expect(shade('#b59f86', 0.6)).toBe('#6d5f50');
    expect(shade('#ffffff', 0)).toBe('#000000');
    expect(shade('#808080', 2)).toBe('#ffffff');
  });
});
