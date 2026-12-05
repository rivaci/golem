import { describe, expect, it } from 'vitest';
import {
  bind,
  bindingLabel,
  defaultKeymap,
  editActionFor,
  editBinding,
  flyActionFor,
  flyBinding,
  parseKeymap,
  serializeKeymap,
  unbind,
  type KeyPress,
} from '../src/core/keymap';

/** A key press: `key` is the character it types, `code` where the key sits (the same as on QWERTY unless given). */
function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  return { key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers };
}

const ctrl = { ctrlKey: true };

describe('editActionFor', () => {
  const keymap = defaultKeymap();

  it('knows the usual shortcuts', () => {
    expect(editActionFor(keymap, press('z', ctrl))).toBe('undo');
    expect(editActionFor(keymap, press('y', ctrl))).toBe('redo');
    expect(editActionFor(keymap, press('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo');
    expect(editActionFor(keymap, press('d', ctrl))).toBe('duplicate');
    expect(editActionFor(keymap, press('ArrowUp', { altKey: true }))).toBe('moveUp');
    expect(editActionFor(keymap, press('ArrowDown', { altKey: true }))).toBe('moveDown');
    expect(editActionFor(keymap, press('Delete'))).toBe('delete');
    expect(editActionFor(keymap, press('Backspace'))).toBe('delete');
    expect(editActionFor(keymap, press('Escape'))).toBe('deselect');
  });

  it('takes Cmd for Ctrl', () => {
    expect(editActionFor(keymap, press('z', { metaKey: true }))).toBe('undo');
  });

  it('needs the exact modifiers', () => {
    expect(editActionFor(keymap, press('z'))).toBeNull();
    expect(editActionFor(keymap, press('Delete', ctrl))).toBeNull();
    expect(editActionFor(keymap, press('ArrowUp'))).toBeNull();
  });

  it('follows the letter marked on the key, whatever the layout', () => {
    // On an AZERTY keyboard, the key marked Z sits where W is on a QWERTY one.
    expect(editActionFor(keymap, { ...press('z', ctrl), code: 'KeyW' })).toBe('undo');
  });
});

describe('flyActionFor', () => {
  const keymap = defaultKeymap();

  it('follows where the key sits, so that WASD on QWERTY is ZQSD on AZERTY', () => {
    expect(flyActionFor(keymap, { ...press('z'), code: 'KeyW' })).toBe('flyForward');
    expect(flyActionFor(keymap, { ...press('q'), code: 'KeyA' })).toBe('flyLeft');
    expect(flyActionFor(keymap, press('s'))).toBe('flyBack');
    expect(flyActionFor(keymap, press('d'))).toBe('flyRight');
    expect(flyActionFor(keymap, { ...press('a'), code: 'KeyQ' })).toBe('flyDown');
    expect(flyActionFor(keymap, press('e'))).toBe('flyUp');
  });

  it('still moves with Shift held, but leaves Ctrl, Alt and Cmd to the shortcuts', () => {
    expect(flyActionFor(keymap, press('W', { shiftKey: true }))).toBe('flyForward');
    expect(flyActionFor(keymap, press('d', ctrl))).toBeNull();
    expect(flyActionFor(keymap, press('d', { altKey: true }))).toBeNull();
    expect(flyActionFor(keymap, press('d', { metaKey: true }))).toBeNull();
  });

  it('ignores keys that do not fly', () => {
    expect(flyActionFor(keymap, press('x'))).toBeNull();
  });
});

describe('editBinding and flyBinding', () => {
  it('wait for a key when a modifier is pressed on its own', () => {
    expect(editBinding(press('Control', ctrl))).toBeNull();
    expect(flyBinding(press('Shift', { shiftKey: true }))).toBeNull();
  });

  it('record a shortcut by its letter, with its modifiers', () => {
    expect(editBinding(press('K', { ctrlKey: true, shiftKey: true }))).toEqual({ key: 'k', ctrl: true, alt: false, shift: true });
  });

  it('record a flying key by where it sits, without modifiers', () => {
    expect(flyBinding({ ...press('z', ctrl), code: 'KeyW' })).toEqual({ key: 'KeyW', ctrl: false, alt: false, shift: false });
  });
});

describe('bind and unbind', () => {
  it('add a key to an action, which then does it', () => {
    const { keymap, takenFrom } = bind(defaultKeymap(), 'duplicate', editBinding(press('j'))!);
    expect(takenFrom).toBeNull();
    expect(editActionFor(keymap, press('j'))).toBe('duplicate');
    expect(editActionFor(keymap, press('d', ctrl))).toBe('duplicate');
  });

  it('take a key from the action that had it, and say which', () => {
    const { keymap, takenFrom } = bind(defaultKeymap(), 'undo', editBinding(press('y', ctrl))!);
    expect(takenFrom).toBe('redo');
    expect(editActionFor(keymap, press('y', ctrl))).toBe('undo');
    expect(keymap.redo).toHaveLength(1);
  });

  it('leave flying keys and shortcuts apart: they are never pressed at the same time', () => {
    const { keymap, takenFrom } = bind(defaultKeymap(), 'deselect', editBinding(press('d'))!);
    expect(takenFrom).toBeNull();
    expect(flyActionFor(keymap, press('d'))).toBe('flyRight');
  });

  it('do not add a key twice to the same action', () => {
    const { keymap } = bind(defaultKeymap(), 'undo', editBinding(press('z', ctrl))!);
    expect(keymap.undo).toHaveLength(1);
  });

  it('remove one key from an action', () => {
    const keymap = unbind(defaultKeymap(), 'delete', 1);
    expect(editActionFor(keymap, press('Delete'))).toBe('delete');
    expect(editActionFor(keymap, press('Backspace'))).toBeNull();
  });

  it('leave the keymap they were given as it was', () => {
    const before = defaultKeymap();
    bind(before, 'undo', editBinding(press('y', ctrl))!);
    unbind(before, 'delete', 0);
    expect(before).toEqual(defaultKeymap());
  });
});

describe('bindingLabel', () => {
  it('names the modifiers, then the key', () => {
    expect(bindingLabel({ key: 'z', ctrl: true, alt: false, shift: true })).toBe('Ctrl+Shift+Z');
    expect(bindingLabel({ key: 'ArrowUp', ctrl: false, alt: true, shift: false })).toBe('Alt+↑');
    expect(bindingLabel({ key: 'Escape', ctrl: false, alt: false, shift: false })).toBe('Esc');
    expect(bindingLabel({ key: ' ', ctrl: false, alt: false, shift: false })).toBe('Space');
  });

  it('names a flying key by the letter on it, when the layout is known', () => {
    const w = { key: 'KeyW', ctrl: false, alt: false, shift: false };
    expect(bindingLabel(w)).toBe('W');
    expect(bindingLabel(w, new Map([['KeyW', 'z']]))).toBe('Z');
    expect(bindingLabel({ ...w, key: 'Digit1' })).toBe('1');
  });
});

describe('parseKeymap', () => {
  it('reads back saved shortcuts', () => {
    const { keymap } = bind(defaultKeymap(), 'flyForward', flyBinding(press('ArrowUp'))!);
    expect(parseKeymap(serializeKeymap(keymap))).toEqual(keymap);
  });

  it('starts from the defaults when nothing usable was saved', () => {
    for (const saved of [null, '', '{ oops', '[]', '"undo"']) expect(parseKeymap(saved)).toEqual(defaultKeymap());
  });

  it('keeps the defaults of the actions missing or unreadable, and ignores unknown ones', () => {
    const saved = JSON.stringify({
      undo: [{ key: 'u', ctrl: false, alt: false, shift: false }],
      redo: [{ key: 'r' }],
      teleport: [{ key: 't', ctrl: false, alt: false, shift: false }],
    });
    const keymap = parseKeymap(saved);
    expect(editActionFor(keymap, press('u'))).toBe('undo');
    expect(keymap.redo).toEqual(defaultKeymap().redo);
    expect(keymap.duplicate).toEqual(defaultKeymap().duplicate);
    expect(Object.keys(keymap)).not.toContain('teleport');
  });

  it('keeps an action that was left without keys', () => {
    const keymap = unbind(defaultKeymap(), 'deselect', 0);
    expect(parseKeymap(serializeKeymap(keymap)).deselect).toEqual([]);
  });
});
