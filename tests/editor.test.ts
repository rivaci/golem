import { describe, expect, it, vi } from 'vitest';
import { addPart, createCharacter, starterCharacter } from '../src/core/character';
import { Editor } from '../src/core/editor';

describe('Editor', () => {
  it('selects a part it adds, as one undo step', () => {
    const editor = new Editor(starterCharacter());
    editor.addPart('sphere');
    expect(editor.selectedPart?.name).toBe('Sphere 1');
    editor.undo();
    expect(editor.character.parts).toHaveLength(5);
    expect(editor.canUndo).toBe(false);
  });

  it('shows a previewed change without recording it', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-2');
    editor.updateSelected({ blend: 0.3 }, true);
    expect(editor.isPreviewing).toBe(true);
    expect(editor.selectedPart?.blend).toBe(0.3);
    expect(editor.canUndo).toBe(false);
  });

  it('records a whole drag as a single step', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-2');
    for (const blend of [0.15, 0.2, 0.25]) editor.updateSelected({ blend }, true);
    editor.commitPreview();
    expect(editor.isPreviewing).toBe(false);
    expect(editor.selectedPart?.blend).toBe(0.25);
    editor.undo();
    expect(editor.selectedPart?.blend).toBe(0.1);
  });

  it('can drop a preview', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-2');
    editor.updateSelected({ blend: 0.3 }, true);
    editor.cancelPreview();
    expect(editor.selectedPart?.blend).toBe(0.1);
  });

  it('deselects a part that disappears, and brings it back on undo', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-3');
    editor.removeSelected();
    expect(editor.selectedId).toBeNull();
    expect(editor.character.parts.map((p) => p.id)).not.toContain('part-3');
    editor.undo();
    expect(editor.character.parts.map((p) => p.id)).toContain('part-3');
  });

  it('deselects the added part when its creation is undone', () => {
    const editor = new Editor(starterCharacter());
    editor.addPart('capsule');
    editor.undo();
    expect(editor.selectedId).toBeNull();
  });

  it('deselects when another character is opened, even one with a part of the same id', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-1');
    const other = addPart(createCharacter('Other'), 'sphere').character;
    expect(other.parts[0].id).toBe('part-1');
    editor.open(other);
    expect(editor.character.name).toBe('Other');
    expect(editor.selectedId).toBeNull();
    editor.undo();
    expect(editor.character.name).toBe('Golem');
  });

  it('selects the copy of a duplicated part, as one undo step', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-2');
    editor.duplicateSelected();
    expect(editor.selectedPart?.name).toBe('Head copy');
    expect(editor.character.parts).toHaveLength(6);
    editor.undo();
    expect(editor.character.parts).toHaveLength(5);
    expect(editor.selectedId).toBeNull();
  });

  it('duplicates nothing when nothing is selected', () => {
    const editor = new Editor(starterCharacter());
    editor.duplicateSelected();
    expect(editor.canUndo).toBe(false);
  });

  it('moves the selected part along the list, as one undo step, and keeps it selected', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-3');
    editor.moveSelected(-1);
    expect(editor.character.parts.map((p) => p.id)).toEqual(['part-1', 'part-3', 'part-2', 'part-4', 'part-5']);
    expect(editor.selectedId).toBe('part-3');
    editor.undo();
    expect(editor.character.parts[2].id).toBe('part-3');
    expect(editor.canUndo).toBe(false);
  });

  it('records nothing when the selected part is already at the end of the list', () => {
    const editor = new Editor(starterCharacter());
    editor.select('part-1');
    editor.moveSelected(-1);
    editor.moveSelected(-1);
    expect(editor.canUndo).toBe(false);
  });

  it('ignores changes to the selected part when nothing is selected', () => {
    const editor = new Editor(starterCharacter());
    editor.updateSelected({ name: 'Nobody' });
    expect(editor.canUndo).toBe(false);
  });

  it('tells its listeners about every change until they unsubscribe', () => {
    const editor = new Editor(starterCharacter());
    const listener = vi.fn();
    const unsubscribe = editor.subscribe(listener);
    editor.select('part-1');
    editor.addPart('sphere');
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    editor.undo();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
