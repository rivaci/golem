import {
  actionLabel,
  bind,
  defaultKeymap,
  EDIT_ACTIONS,
  editBinding,
  FLY_ACTIONS,
  flyBinding,
  isFlyAction,
  unbind,
  type Action,
  type Binding,
  type Keymap,
} from '../core/keymap';
import { el } from './dom';

/** What the dialog needs from the editor: the shortcuts, a way to change them, and their names. */
export interface ShortcutsHost {
  readonly keymap: Keymap;
  changeKeymap(keymap: Keymap): void;
  label(binding: Binding): string;
}

/** The mouse in the 3D view, which cannot be changed: listed so that the dialog shows every way to work. */
const MOUSE: [string, string][] = [
  ['Orbit', 'Drag'],
  ['Pan', 'Middle-drag, or Shift + drag'],
  ['Zoom', 'Scroll'],
  ['Fly', 'Hold the right button'],
  ['Slide up, down or sideways', 'Hold both buttons'],
  ['Fly faster or slower', 'Scroll while flying'],
  ['Select a part', 'Click it'],
];

/** The list of every shortcut, where a key can be added to an action or taken from it. */
export class ShortcutsDialog {
  readonly element: HTMLDialogElement;
  private readonly host: ShortcutsHost;
  private readonly sections: HTMLElement;
  private readonly notice: HTMLElement;
  /** The action waiting for a key, and the button that shows it is waiting. */
  private capture: { action: Action; button: HTMLButtonElement } | null = null;

  constructor(element: HTMLDialogElement, host: ShortcutsHost) {
    this.element = element;
    this.host = host;
    this.sections = el('div');
    this.notice = el('p', { className: 'notice' });
    this.notice.setAttribute('aria-live', 'polite');
    const reset = el('button', { type: 'button' }, 'Restore defaults');
    reset.addEventListener('click', () => this.change(defaultKeymap(), 'Every shortcut is back to its default.'));
    const close = el('button', { type: 'button', className: 'primary' }, 'Close');
    close.addEventListener('click', () => element.close());
    element.append(
      el('h2', {}, 'Shortcuts'),
      el('p', { className: 'hint' }, 'Click + then press a key to give it to an action, or × to take one away.'),
      this.sections,
      this.notice,
      el('div', { className: 'actions' }, reset, close),
    );
    // While a key is awaited, every key goes to it, Esc included, which gives up rather than closing.
    element.addEventListener('keydown', (e) => this.keydown(e), true);
    element.addEventListener('close', () => this.stopCapture());
  }

  open(): void {
    this.notice.textContent = '';
    this.render();
    this.element.showModal();
  }

  render(): void {
    this.capture = null;
    const keymap = this.host.keymap;
    this.sections.replaceChildren(
      el('h3', {}, 'Editing'),
      ...EDIT_ACTIONS.map(({ id, label }) => this.row(id, label, keymap[id])),
      el('h3', {}, 'Flying, while the right button is held'),
      ...FLY_ACTIONS.map(({ id, label }) => this.row(id, label, keymap[id])),
      el('h3', {}, 'Mouse, in the 3D view'),
      ...MOUSE.map(([label, how]) => el('div', { className: 'shortcut' }, el('span', {}, label), el('span', { className: 'how' }, how))),
    );
  }

  private row(action: Action, label: string, bindings: readonly Binding[]): HTMLElement {
    const keys = bindings.map((binding, index) => {
      const name = this.host.label(binding);
      const remove = el('button', { type: 'button', className: 'remove', title: `Take ${name} away from “${label}”` }, '×');
      remove.addEventListener('click', () => this.change(unbind(this.host.keymap, action, index), ''));
      return el('kbd', {}, name, remove);
    });
    const add = el('button', { type: 'button', className: 'add', title: `Give a key to “${label}”` }, '+');
    add.addEventListener('click', () => this.startCapture(action, add));
    add.addEventListener('blur', () => this.stopCapture());
    return el('div', { className: 'shortcut' }, el('span', {}, label), el('span', { className: 'keys' }, ...keys, add));
  }

  private startCapture(action: Action, button: HTMLButtonElement): void {
    this.stopCapture();
    this.capture = { action, button };
    button.textContent = 'Press a key…';
    button.classList.add('waiting');
  }

  private stopCapture(): void {
    if (!this.capture) return;
    this.capture.button.textContent = '+';
    this.capture.button.classList.remove('waiting');
    this.capture = null;
  }

  private keydown(event: KeyboardEvent): void {
    const capture = this.capture;
    if (!capture) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      this.stopCapture();
      return;
    }
    const added = isFlyAction(capture.action) ? flyBinding(event) : editBinding(event);
    if (!added) return; // a modifier on its own: the key is still to come
    const { keymap, takenFrom } = bind(this.host.keymap, capture.action, added);
    const name = this.host.label(added);
    this.change(keymap, takenFrom ? `${name} no longer does “${actionLabel(takenFrom)}”.` : '');
  }

  private change(keymap: Keymap, notice: string): void {
    this.host.changeKeymap(keymap);
    this.notice.textContent = notice;
    this.render();
  }
}
