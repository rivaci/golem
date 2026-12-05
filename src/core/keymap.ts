// The keyboard shortcuts, which the user can change. Editing shortcuts name a key by the
// character it types (KeyboardEvent.key), so that Ctrl+Z is the key marked Z whatever the
// layout. Flying keys name it by where it sits on the keyboard (KeyboardEvent.code), so that
// W, A, S, D on a QWERTY keyboard are Z, Q, S, D on an AZERTY one.

export type EditAction = 'undo' | 'redo' | 'duplicate' | 'moveUp' | 'moveDown' | 'delete' | 'deselect';
export type FlyAction = 'flyForward' | 'flyBack' | 'flyLeft' | 'flyRight' | 'flyDown' | 'flyUp';
export type Action = EditAction | FlyAction;

/**
 * A key and the modifiers held with it: `key` is a KeyboardEvent.key in lower case for an editing
 * shortcut, a KeyboardEvent.code for a flying key. Ctrl stands for Cmd too. Flying keys have no modifiers.
 */
export interface Binding {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

/** The keys of every action. An action may have several, or none. */
export type Keymap = Readonly<Record<Action, readonly Binding[]>>;

/** What a key press tells: a KeyboardEvent has all of it. */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

interface ActionInfo<A extends Action> {
  id: A;
  label: string;
  defaults: readonly Binding[];
}

export const EDIT_ACTIONS: readonly ActionInfo<EditAction>[] = [
  { id: 'undo', label: 'Undo', defaults: [binding('z', { ctrl: true })] },
  { id: 'redo', label: 'Redo', defaults: [binding('y', { ctrl: true }), binding('z', { ctrl: true, shift: true })] },
  { id: 'duplicate', label: 'Duplicate the selected part', defaults: [binding('d', { ctrl: true })] },
  { id: 'moveUp', label: 'Move the selected part up the list', defaults: [binding('ArrowUp', { alt: true })] },
  { id: 'moveDown', label: 'Move the selected part down the list', defaults: [binding('ArrowDown', { alt: true })] },
  { id: 'delete', label: 'Delete the selected part', defaults: [binding('Delete'), binding('Backspace')] },
  { id: 'deselect', label: 'Deselect', defaults: [binding('Escape')] },
];

export const FLY_ACTIONS: readonly ActionInfo<FlyAction>[] = [
  { id: 'flyForward', label: 'Forward', defaults: [binding('KeyW')] }, // Z on an AZERTY keyboard
  { id: 'flyBack', label: 'Back', defaults: [binding('KeyS')] },
  { id: 'flyLeft', label: 'Left', defaults: [binding('KeyA')] }, // Q on AZERTY
  { id: 'flyRight', label: 'Right', defaults: [binding('KeyD')] },
  { id: 'flyDown', label: 'Down', defaults: [binding('KeyQ')] }, // A on AZERTY
  { id: 'flyUp', label: 'Up', defaults: [binding('KeyE')] },
];

const ACTIONS: readonly ActionInfo<Action>[] = [...EDIT_ACTIONS, ...FLY_ACTIONS];

/** Keys that only modify others: pressed on their own, they make no binding. */
const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock']);

function binding(key: string, modifiers: Partial<Omit<Binding, 'key'>> = {}): Binding {
  return { key, ctrl: false, alt: false, shift: false, ...modifiers };
}

export function defaultKeymap(): Keymap {
  return Object.fromEntries(ACTIONS.map((action) => [action.id, action.defaults])) as Keymap;
}

export function isFlyAction(action: Action): action is FlyAction {
  return FLY_ACTIONS.some((info) => info.id === action);
}

export function actionLabel(action: Action): string {
  return ACTIONS.find((info) => info.id === action)?.label ?? action;
}

/** The binding a key press makes for an editing shortcut, or null for a modifier on its own. */
export function editBinding(press: KeyPress): Binding | null {
  if (MODIFIERS.has(press.key)) return null;
  // Shift turns letters to capitals: the binding keeps the letter and says Shift.
  const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  return { key, ctrl: press.ctrlKey || press.metaKey, alt: press.altKey, shift: press.shiftKey };
}

/** The binding a key press makes for a flying key: where the key sits, without modifiers. */
export function flyBinding(press: KeyPress): Binding | null {
  if (MODIFIERS.has(press.key) || press.code === '') return null;
  return binding(press.code);
}

/** The editing action a key press triggers, if any. */
export function editActionFor(keymap: Keymap, press: KeyPress): EditAction | null {
  const pressed = editBinding(press);
  return pressed ? (EDIT_ACTIONS.find((info) => keymap[info.id].some((b) => same(b, pressed)))?.id ?? null) : null;
}

/** The way a key press moves the camera while flying, if any. */
export function flyActionFor(keymap: Keymap, press: KeyPress): FlyAction | null {
  // With Ctrl, Alt or Cmd, the key is a shortcut, not a move (Ctrl+D still duplicates while flying).
  if (press.ctrlKey || press.altKey || press.metaKey) return null;
  const pressed = flyBinding(press);
  return pressed ? (FLY_ACTIONS.find((info) => keymap[info.id].some((b) => same(b, pressed)))?.id ?? null) : null;
}

/**
 * Adds a key to an action. A key does one thing only: if another action of the same kind
 * (editing or flying) had it, it loses it, and `takenFrom` says which. Flying keys and shortcuts
 * can share keys, since flying keys only count while the right button is held.
 */
export function bind(keymap: Keymap, action: Action, added: Binding): { keymap: Keymap; takenFrom: Action | null } {
  const next: Record<Action, readonly Binding[]> = { ...keymap };
  let takenFrom: Action | null = null;
  for (const { id } of isFlyAction(action) ? FLY_ACTIONS : EDIT_ACTIONS) {
    if (id !== action && keymap[id].some((b) => same(b, added))) {
      next[id] = keymap[id].filter((b) => !same(b, added));
      takenFrom = id;
    }
  }
  if (!keymap[action].some((b) => same(b, added))) next[action] = [...keymap[action], added];
  return { keymap: next, takenFrom };
}

/** Removes the key at `index` from an action. */
export function unbind(keymap: Keymap, action: Action, index: number): Keymap {
  return { ...keymap, [action]: keymap[action].filter((_, i) => i !== index) };
}

const KEY_NAMES = new Map([
  [' ', 'Space'],
  ['Escape', 'Esc'],
  ['ArrowUp', '↑'],
  ['ArrowDown', '↓'],
  ['ArrowLeft', '←'],
  ['ArrowRight', '→'],
]);

/**
 * How a binding reads, such as Ctrl+Shift+Z. `layout` gives the character on each key by its
 * KeyboardEvent.code, when the browser tells it: a flying key is then named as it is marked.
 */
export function bindingLabel(b: Binding, layout?: ReadonlyMap<string, string>): string {
  const marked = layout?.get(b.key);
  const name =
    KEY_NAMES.get(b.key) ??
    marked?.toUpperCase() ??
    /^(?:Key|Digit)(.)$/.exec(b.key)?.[1] ??
    (b.key.length === 1 ? b.key.toUpperCase() : b.key);
  return [b.ctrl && 'Ctrl', b.alt && 'Alt', b.shift && 'Shift', name].filter(Boolean).join('+');
}

export function serializeKeymap(keymap: Keymap): string {
  return JSON.stringify(keymap);
}

/** Reads saved shortcuts. An action missing or unreadable keeps its default keys; unknown ones are dropped. */
export function parseKeymap(json: string | null): Keymap {
  const keymap: Record<Action, readonly Binding[]> = { ...defaultKeymap() };
  let data: unknown = null;
  try {
    data = json === null ? null : JSON.parse(json);
  } catch {
    // Unreadable: the defaults stand.
  }
  if (!isObject(data)) return keymap;
  for (const { id } of ACTIONS) {
    const saved = Object.hasOwn(data, id) ? data[id] : undefined;
    if (Array.isArray(saved) && saved.every(isBinding)) {
      keymap[id] = saved.map(({ key, ctrl, alt, shift }) => ({ key, ctrl, alt, shift }));
    }
  }
  return keymap;
}

function same(a: Binding, b: Binding): boolean {
  return a.key === b.key && a.ctrl === b.ctrl && a.alt === b.alt && a.shift === b.shift;
}

function isBinding(value: unknown): value is Binding {
  return (
    isObject(value) &&
    typeof value.key === 'string' &&
    value.key !== '' &&
    typeof value.ctrl === 'boolean' &&
    typeof value.alt === 'boolean' &&
    typeof value.shift === 'boolean'
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
