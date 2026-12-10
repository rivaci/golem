import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL } from '../src/core/materials';
import {
  addPart,
  choosePattern,
  createCharacter,
  DEFAULT_COLOR,
  DEFAULT_PATTERN_SCALE,
  DEFAULT_RELIEF,
  duplicatePart,
  movePart,
  parseCharacter,
  removePart,
  serializeCharacter,
  starterCharacter,
  updatePart,
  type Character,
  type Shape,
  type ShapeKind,
} from '../src/core/character';

/** The starter golem, with one part of each kind added after it. */
function withEveryKind(): Character {
  let c = starterCharacter();
  for (const kind of ['ellipsoid', 'box', 'torus'] as ShapeKind[]) c = addPart(c, kind).character;
  return c;
}

describe('editing parts', () => {
  it('gives new parts unique ids and numbered names', () => {
    const first = addPart(createCharacter(), 'sphere');
    const second = addPart(first.character, 'sphere');
    const third = addPart(second.character, 'capsule');
    expect([first.id, second.id, third.id]).toEqual(['part-1', 'part-2', 'part-3']);
    expect(third.character.parts.map((p) => p.name)).toEqual(['Sphere 1', 'Sphere 2', 'Capsule 1']);
  });

  it('adds every kind of shape', () => {
    const added = withEveryKind().parts.slice(5);
    expect(added.map((p) => [p.name, p.shape.kind])).toEqual([
      ['Ellipsoid 1', 'ellipsoid'],
      ['Box 1', 'box'],
      ['Torus 1', 'torus'],
    ]);
  });

  it('never reuses the id of a part still present', () => {
    const c = removePart(starterCharacter(), 'part-2');
    expect(addPart(c, 'sphere').id).toBe('part-6');
  });

  it('never changes the character it was given', () => {
    const before = starterCharacter();
    const snapshot = structuredClone(before);
    addPart(before, 'capsule');
    duplicatePart(before, 'part-3');
    movePart(before, 'part-3', 1);
    updatePart(before, 'part-1', { name: 'Chest' });
    removePart(before, 'part-2');
    expect(before).toEqual(snapshot);
  });

  it('gives each new part its own shape object', () => {
    const one = addPart(createCharacter(), 'sphere');
    const two = addPart(one.character, 'sphere');
    const [a, b] = two.character.parts;
    expect(a.shape).not.toBe(b.shape);
  });

  it('updates only the requested part', () => {
    const c = updatePart(starterCharacter(), 'part-2', { blend: 0.3 });
    expect(c.parts.find((p) => p.id === 'part-2')?.blend).toBe(0.3);
    expect(c.parts.find((p) => p.id === 'part-1')?.blend).toBe(0);
  });

  it('refuses to update a part that does not exist', () => {
    expect(() => updatePart(starterCharacter(), 'nope', { name: 'x' })).toThrow(/Unknown part/);
  });

  it('duplicates a part right after it in the list, with a new id', () => {
    const { character, id } = duplicatePart(starterCharacter(), 'part-3');
    expect(id).toBe('part-6');
    expect(character.parts.map((p) => p.id)).toEqual(['part-1', 'part-2', 'part-3', 'part-6', 'part-4', 'part-5']);
    const [original, copy] = character.parts.slice(2, 4);
    expect(copy).toMatchObject({ name: 'Arm copy', blend: original.blend, carve: original.carve, mirror: original.mirror });
  });

  it('moves the copy a little to the side, so that it does not hide in its original', () => {
    // New parts start at x = 0, so the copies land exactly 0.1 to the side.
    const sphere = addPart(createCharacter(), 'sphere');
    expect(duplicatePart(sphere.character, sphere.id).character.parts[1].shape).toEqual({
      kind: 'sphere',
      center: [0.1, 1.2, 0.35],
      radius: 0.15,
    });
    const capsule = addPart(createCharacter(), 'capsule');
    expect(duplicatePart(capsule.character, capsule.id).character.parts[1].shape).toEqual({
      kind: 'capsule',
      a: [0.1, 1, 0.35],
      b: [0.1, 1.3, 0.35],
      radius: 0.08,
      radiusB: 0.08,
    });
    const box = addPart(createCharacter(), 'box');
    expect(duplicatePart(box.character, box.id).character.parts[1].shape).toEqual({
      kind: 'box',
      center: [0.1, 1.2, 0.35],
      size: [0.3, 0.2, 0.16],
      rounding: 0.03,
    });
  });

  it('refuses to duplicate a part that does not exist', () => {
    expect(() => duplicatePart(starterCharacter(), 'nope')).toThrow(/Unknown part/);
  });

  it('moves a part up or down the list', () => {
    const c = starterCharacter();
    const ids = (moved: typeof c) => moved.parts.map((p) => p.id);
    expect(ids(movePart(c, 'part-3', -1))).toEqual(['part-1', 'part-3', 'part-2', 'part-4', 'part-5']);
    expect(ids(movePart(c, 'part-3', 1))).toEqual(['part-1', 'part-2', 'part-4', 'part-3', 'part-5']);
  });

  it('leaves the character as it is when a part cannot move further', () => {
    const c = starterCharacter();
    expect(movePart(c, 'part-1', -1)).toBe(c);
    expect(movePart(c, 'part-5', 1)).toBe(c);
  });

  it('refuses to move a part that does not exist', () => {
    expect(() => movePart(starterCharacter(), 'nope', 1)).toThrow(/Unknown part/);
  });
});

describe('character files', () => {
  it('reads back what it writes', () => {
    const c = starterCharacter();
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads back every kind of shape', () => {
    const c = withEveryKind();
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads back a capsule with a different radius at each end', () => {
    const added = addPart(createCharacter(), 'capsule');
    const shape: Shape = { kind: 'capsule', a: [0, 1, 0], b: [0, 1.4, 0.1], radius: 0.09, radiusB: 0.04 };
    const c = updatePart(added.character, added.id, { shape });
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads files saved before capsules could taper, with the same radius at both ends', () => {
    const old = JSON.parse(serializeCharacter(starterCharacter()));
    for (const part of old.parts) delete part.shape.radiusB;
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  const valid = () => JSON.parse(serializeCharacter(withEveryKind()));
  const cases: [string, (data: any) => unknown, RegExp][] = [
    ['another kind of file', (d) => ({ ...d, format: 'other' }), /not a Golem character/],
    ['a newer version', (d) => ({ ...d, version: 2 }), /Unsupported file version/],
    ['two parts with the same id', (d) => ((d.parts[1].id = d.parts[0].id), d), /reuses the id/],
    ['a negative radius', (d) => ((d.parts[0].shape.radius = -1), d), /radius must be a number > 0/],
    ['a negative blend', (d) => ((d.parts[0].blend = -0.1), d), /blend must be a number ≥ 0/],
    ['an unknown shape', (d) => ((d.parts[0].shape.kind = 'cube'), d), /unknown shape "cube"/],
    ['a point with two coordinates', (d) => ((d.parts[1].shape.center = [0, 1]), d), /center must be \[x, y, z\]/],
    ['a capsule with one end', (d) => (delete d.parts[0].shape.b, d), /a and b must be \[x, y, z\]/],
    ['a capsule with a flat end', (d) => ((d.parts[0].shape.radiusB = 0), d), /radiusB must be a number > 0/],
    ['an ellipsoid with a flat side', (d) => ((d.parts[5].shape.radii[1] = 0), d), /radii must be three numbers > 0/],
    ['a box with two sides', (d) => ((d.parts[6].shape.size = [1, 1]), d), /size must be three numbers > 0/],
    ['a negative rounding', (d) => ((d.parts[6].shape.rounding = -0.1), d), /rounding must be a number ≥ 0/],
    ['a torus without a tube', (d) => ((d.parts[7].shape.tube = 0), d), /tube must be a number > 0/],
    ['a torus around an unknown axis', (d) => ((d.parts[7].shape.axis = 'w'), d), /axis must be "x", "y" or "z"/],
    ['a missing mirror flag', (d) => (delete d.parts[2].mirror, d), /mirror must be true or false/],
    ['a hidden flag that is not true or false', (d) => ((d.parts[0].hidden = 'yes'), d), /hidden must be true or false/],
    ['a locked flag that is not true or false', (d) => ((d.parts[0].locked = 1), d), /locked must be true or false/],
    ['a carve flag that is not true or false', (d) => ((d.parts[0].carve = 'no'), d), /carve must be true or false/],
    ['a color that is not #rrggbb', (d) => ((d.parts[0].color = 'red'), d), /color must be written #rrggbb/],
    ['a color with three digits', (d) => ((d.parts[0].color = '#f80'), d), /color must be written #rrggbb/],
    ['a roughness above 1', (d) => ((d.parts[0].roughness = 1.5), d), /roughness must be a number from 0 to 1/],
    ['a negative metalness', (d) => ((d.parts[0].metalness = -0.1), d), /metalness must be a number from 0 to 1/],
    ['a metalness that is not a number', (d) => ((d.parts[0].metalness = 'shiny'), d), /metalness must be a number from 0 to 1/],
    ['a pattern that is not an object', (d) => ((d.parts[0].pattern = 'noise'), d), /pattern must be an object, or null/],
    ['an unknown pattern', (d) => ((d.parts[0].pattern = { kind: 'dots', color: '#000000', scale: 0.1 }), d), /pattern kind must be "noise", "cells", "stripes"/],
    ['a pattern without a color', (d) => ((d.parts[0].pattern = { kind: 'noise', scale: 0.1 }), d), /pattern color must be written #rrggbb/],
    ['a pattern of size 0', (d) => ((d.parts[0].pattern = { kind: 'cells', color: '#000000', scale: 0 }), d), /pattern scale must be a number > 0/],
    ['a relief above 1', (d) => ((d.parts[0].pattern = { kind: 'cells', color: '#000000', scale: 0.1, relief: 2 }), d), /pattern relief must be a number from 0 to 1/],
  ];
  for (const [what, corrupt, message] of cases) {
    it(`rejects ${what}`, () => {
      expect(() => parseCharacter(JSON.stringify(corrupt(valid())))).toThrow(message);
    });
  }

  it('keeps hidden and locked parts hidden and locked', () => {
    const c = updatePart(updatePart(starterCharacter(), 'part-2', { hidden: true }), 'part-3', { locked: true });
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads files saved before parts could be hidden or locked', () => {
    const old = JSON.parse(serializeCharacter(starterCharacter()));
    for (const part of old.parts) {
      delete part.hidden;
      delete part.locked;
    }
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  it('adds parts that do not carve', () => {
    expect(addPart(createCharacter(), 'sphere').character.parts[0].carve).toBe(false);
  });

  it('keeps carving parts carving', () => {
    const c = updatePart(starterCharacter(), 'part-2', { carve: true });
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads files saved before parts could carve, with parts that add', () => {
    const old = JSON.parse(serializeCharacter(starterCharacter()));
    for (const part of old.parts) delete part.carve;
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  it('gives new parts the clay color, which copies keep', () => {
    const { character, id } = addPart(createCharacter(), 'sphere');
    expect(character.parts[0].color).toBe(DEFAULT_COLOR);
    const red = updatePart(character, id, { color: '#ff0000' });
    expect(duplicatePart(red, id).character.parts[1].color).toBe('#ff0000');
  });

  it('keeps the color of each part', () => {
    const c = updatePart(starterCharacter(), 'part-2', { color: '#3a7bd5' });
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads colors written in capitals, and writes them in small letters', () => {
    const data = JSON.parse(serializeCharacter(starterCharacter()));
    data.parts[0].color = '#3A7BD5';
    expect(parseCharacter(JSON.stringify(data)).parts[0].color).toBe('#3a7bd5');
  });

  it('reads files saved before parts had a color, in clay', () => {
    const old = JSON.parse(serializeCharacter(starterCharacter()));
    for (const part of old.parts) delete part.color;
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  it('gives new parts the clay material, which copies keep', () => {
    const { character, id } = addPart(createCharacter(), 'sphere');
    expect(character.parts[0]).toMatchObject(DEFAULT_MATERIAL);
    const metal = updatePart(character, id, { roughness: 0.3, metalness: 1 });
    expect(duplicatePart(metal, id).character.parts[1]).toMatchObject({ roughness: 0.3, metalness: 1 });
  });

  it('keeps the roughness and metalness of each part', () => {
    const c = updatePart(starterCharacter(), 'part-2', { roughness: 0.3, metalness: 1 });
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads files saved before parts had a material, in clay', () => {
    const old = JSON.parse(serializeCharacter(starterCharacter()));
    for (const part of old.parts) {
      delete part.roughness;
      delete part.metalness;
    }
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  it('adds parts without a pattern', () => {
    expect(addPart(createCharacter(), 'sphere').character.parts[0].pattern).toBeNull();
  });

  it('keeps the pattern of each part', () => {
    const c = updatePart(starterCharacter(), 'part-2', { pattern: { kind: 'stripes', color: '#3a2b1c', scale: 0.2, relief: 0.8 } });
    expect(parseCharacter(serializeCharacter(c))).toEqual(c);
  });

  it('reads files saved before parts could have a pattern, without one', () => {
    const old = JSON.parse(serializeCharacter(starterCharacter()));
    for (const part of old.parts) delete part.pattern;
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  it('reads patterns saved before they had relief, with the usual relief', () => {
    const c = updatePart(starterCharacter(), 'part-2', { pattern: { kind: 'cells', color: '#3a2b1c', scale: 0.2, relief: DEFAULT_RELIEF } });
    const old = JSON.parse(serializeCharacter(c));
    delete old.parts[1].pattern.relief;
    expect(parseCharacter(JSON.stringify(old))).toEqual(c);
  });

  it('starts a pattern in a darker shade of the part, and keeps its color, size and relief when it changes kind', () => {
    const part = { ...starterCharacter().parts[0], color: '#b59f86' };
    const noise = choosePattern(part, 'noise');
    expect(noise).toEqual({ kind: 'noise', color: '#6d5f50', scale: DEFAULT_PATTERN_SCALE, relief: DEFAULT_RELIEF });
    expect(choosePattern({ ...part, pattern: { ...noise!, scale: 0.3, relief: 0.1 } }, 'cells')).toEqual({
      kind: 'cells',
      color: '#6d5f50',
      scale: 0.3,
      relief: 0.1,
    });
    expect(choosePattern({ ...part, pattern: noise }, null)).toBeNull();
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseCharacter('{ oops')).toThrow(/not a valid JSON file/);
  });
});
