import { describe, expect, it } from 'vitest';
import {
  addPart,
  createCharacter,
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
  ];
  for (const [what, corrupt, message] of cases) {
    it(`rejects ${what}`, () => {
      expect(() => parseCharacter(JSON.stringify(corrupt(valid())))).toThrow(message);
    });
  }

  it('rejects text that is not JSON', () => {
    expect(() => parseCharacter('{ oops')).toThrow(/not a valid JSON file/);
  });
});
