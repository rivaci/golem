import { describe, expect, it } from 'vitest';
import {
  addPart,
  createCharacter,
  duplicatePart,
  movePart,
  parseCharacter,
  removePart,
  serializeCharacter,
  starterCharacter,
  updatePart,
} from '../src/core/character';

describe('editing parts', () => {
  it('gives new parts unique ids and numbered names', () => {
    const first = addPart(createCharacter(), 'sphere');
    const second = addPart(first.character, 'sphere');
    const third = addPart(second.character, 'capsule');
    expect([first.id, second.id, third.id]).toEqual(['part-1', 'part-2', 'part-3']);
    expect(third.character.parts.map((p) => p.name)).toEqual(['Sphere 1', 'Sphere 2', 'Capsule 1']);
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
    expect(copy).toMatchObject({ name: 'Arm copy', blend: original.blend, mirror: original.mirror });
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

  const valid = () => JSON.parse(serializeCharacter(starterCharacter()));
  const cases: [string, (data: any) => unknown, RegExp][] = [
    ['another kind of file', (d) => ({ ...d, format: 'other' }), /not a Golem character/],
    ['a newer version', (d) => ({ ...d, version: 2 }), /Unsupported file version/],
    ['two parts with the same id', (d) => ((d.parts[1].id = d.parts[0].id), d), /reuses the id/],
    ['a negative radius', (d) => ((d.parts[0].shape.radius = -1), d), /radius must be a number > 0/],
    ['a negative blend', (d) => ((d.parts[0].blend = -0.1), d), /blend must be a number ≥ 0/],
    ['an unknown shape', (d) => ((d.parts[0].shape.kind = 'cube'), d), /unknown shape "cube"/],
    ['a point with two coordinates', (d) => ((d.parts[1].shape.center = [0, 1]), d), /center must be \[x, y, z\]/],
    ['a missing mirror flag', (d) => (delete d.parts[2].mirror, d), /mirror must be true or false/],
    ['a hidden flag that is not true or false', (d) => ((d.parts[0].hidden = 'yes'), d), /hidden must be true or false/],
    ['a locked flag that is not true or false', (d) => ((d.parts[0].locked = 1), d), /locked must be true or false/],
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
    const old = valid();
    for (const part of old.parts) {
      delete part.hidden;
      delete part.locked;
    }
    expect(parseCharacter(JSON.stringify(old))).toEqual(starterCharacter());
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseCharacter('{ oops')).toThrow(/not a valid JSON file/);
  });
});
