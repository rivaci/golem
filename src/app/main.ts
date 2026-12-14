import './style.css';
import { bakeTextures } from '../core/bake';
import {
  createCharacter,
  parseCharacter,
  serializeCharacter,
  starterCharacter,
  type Character,
  type ShapeKind,
} from '../core/character';
import { Editor } from '../core/editor';
import { partAt } from '../core/field';
import { FLY_SPEED, savedSpeed } from '../core/fly';
import { exportGlb } from '../core/gltf';
import { moveHandle } from '../core/handles';
import {
  bindingLabel,
  defaultKeymap,
  editActionFor,
  parseKeymap,
  serializeKeymap,
  type Action,
  type EditAction,
  type Keymap,
} from '../core/keymap';
import { meshCharacter, paintMesh, sameSurface, type Mesh } from '../core/mesher';
import { encodePng } from '../core/png';
import { unwrap } from '../core/unwrap';
import { withShortcut } from './dom';
import { Panel } from './panel';
import { ShortcutsDialog } from './shortcuts';
import { Viewport } from './viewport';

const STORAGE_KEY = 'golem.character';
const FLY_SPEED_KEY = 'golem.flySpeed';
const SHORTCUTS_KEY = 'golem.shortcuts';
/** Mesh detail while a slider or a handle is being dragged, so that the preview keeps up. */
const DRAG_RESOLUTION = 40;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;

const editor = new Editor(restore() ?? starterCharacter());
const resolutionSelect = $<HTMLSelectElement>('#resolution');
const fileInput = $<HTMLInputElement>('#file-input');
const statusBar = $<HTMLElement>('#status');
const emptyHint = $<HTMLElement>('#empty-hint');
const addButton = $<HTMLButtonElement>('#add-button');
const addMenu = $<HTMLElement>('#add-menu');
const flySpeedInput = $<HTMLInputElement>('#fly-speed');
const flySpeedOutput = $<HTMLOutputElement>('#fly-speed-value');
const viewHint = $<HTMLElement>('#view-hint');

const viewport = startViewport();
const panel = new Panel($('#panel'), editor, (action) => shortcutOf(action));

/** The 3D view, or null when the browser has no WebGL: the rest of the editor works without it. */
function startViewport(): Viewport | null {
  const container = $('#viewport');
  try {
    return new Viewport(container, {
      onPick: (point) => editor.select(point ? partAt(editor.character, point) : null),
      onHandleMove: (key, position) => {
        const part = editor.selectedPart;
        if (part) editor.updateSelected({ shape: moveHandle(part.shape, key, position) }, true);
      },
      onHandleRelease: () => editor.commitPreview(),
      onFlySpeedChange: (speed) => {
        setFlySpeed(speed);
        showMessage(`Flying at ${Number(speed.toPrecision(2))} units per second.`);
      },
    });
  } catch (error) {
    console.error(error);
    for (const overlay of container.querySelectorAll<HTMLElement>('.overlay')) overlay.hidden = overlay.id !== 'no-webgl';
    return null;
  }
}

// ── Meshing ──────────────────────────────────────────────────────────────────────────────

let meshed: { character: Character; resolution: number; mesh: Mesh; ms: number } | null = null;
let remeshQueued = false;

function fullResolution(): number {
  return Number(resolutionSelect.value);
}

function scheduleRemesh(): void {
  if (remeshQueued) return;
  remeshQueued = true;
  requestAnimationFrame(() => {
    remeshQueued = false;
    const character = editor.character;
    const resolution = editor.isPreviewing ? Math.min(DRAG_RESOLUTION, fullResolution()) : fullResolution();
    if (meshed && meshed.character === character && meshed.resolution === resolution) return;
    // A change of colors or materials alone keeps the surface: it is only painted again, at the
    // detail it has, even while a color or a material is being picked.
    if (meshed && sameSurface(meshed.character, character) && (meshed.resolution === resolution || editor.isPreviewing)) {
      meshed = { ...meshed, character, mesh: paintMesh(character, meshed.mesh) };
    } else {
      const start = performance.now();
      meshed = { character, resolution, mesh: meshCharacter(character, resolution), ms: performance.now() - start };
    }
    const { mesh } = meshed;
    viewport?.setMesh(mesh);
    showStats();
  });
}

/** The mesh at full detail, for export. */
function finalMesh(): Mesh {
  const resolution = fullResolution();
  if (meshed && meshed.character === editor.character && meshed.resolution === resolution) return meshed.mesh;
  return meshCharacter(editor.character, resolution);
}

// ── Status bar ───────────────────────────────────────────────────────────────────────────

let messageTimer = 0;

function showStats(): void {
  if (messageTimer || !meshed) return;
  const { character, mesh, ms } = meshed;
  statusBar.className = '';
  statusBar.textContent = [
    plural(character.parts.length, 'part'),
    plural(mesh.positions.length / 3, 'vertex', 'vertices'),
    plural(mesh.indices.length / 3, 'triangle'),
    `meshed in ${Math.round(ms)} ms`,
  ].join(' · ');
}

function showMessage(text: string, isError = false): void {
  clearTimeout(messageTimer);
  statusBar.className = isError ? 'error' : '';
  statusBar.textContent = text;
  messageTimer = window.setTimeout(() => {
    messageTimer = 0;
    showStats();
  }, 4000);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
}

// ── Saving ───────────────────────────────────────────────────────────────────────────────

let lastSaved: Character | null = null;

function autosave(): void {
  if (editor.isPreviewing || editor.character === lastSaved) return;
  lastSaved = editor.character;
  try {
    localStorage.setItem(STORAGE_KEY, serializeCharacter(editor.character));
  } catch {
    // Storage can be full or disabled; the editor works without it.
  }
}

function restore(): Character | null {
  try {
    const json = localStorage.getItem(STORAGE_KEY);
    return json ? parseCharacter(json) : null;
  } catch {
    return null;
  }
}

function download(data: BlobPart, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'character'
  );
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;
  try {
    editor.open(parseCharacter(await file.text()));
    showMessage(`Opened ${file.name}.`);
  } catch (error) {
    showMessage(`Could not open ${file.name}: ${(error as Error).message}`, true);
  }
});

// ── Flying speed ─────────────────────────────────────────────────────────────────────────

/** Gives the flying speed to the 3D view, shows it on its slider, and keeps it for the next visit. */
function setFlySpeed(speed: number): void {
  if (viewport) viewport.flySpeed = speed;
  flySpeedInput.value = String(Math.log(speed));
  flySpeedOutput.value = String(Number(speed.toPrecision(2)));
  try {
    localStorage.setItem(FLY_SPEED_KEY, String(speed));
  } catch {
    // Storage can be full or disabled; the speed then lasts until the page is closed.
  }
}

function restoreFlySpeed(): number {
  try {
    return savedSpeed(localStorage.getItem(FLY_SPEED_KEY));
  } catch {
    return savedSpeed(null);
  }
}

// The slider moves along the logarithm of the speed, as the wheel does: each step multiplies it.
flySpeedInput.min = String(Math.log(FLY_SPEED.min));
flySpeedInput.max = String(Math.log(FLY_SPEED.max));
flySpeedInput.addEventListener('input', () => setFlySpeed(Math.exp(Number(flySpeedInput.value))));
setFlySpeed(restoreFlySpeed());

// ── Toolbar and keyboard ─────────────────────────────────────────────────────────────────

/** What each editing shortcut does; the toolbar buttons of the same names do the same. */
const editActions: Record<EditAction, () => void> = {
  undo: () => editor.undo(),
  redo: () => editor.redo(),
  duplicate: () => editor.duplicateSelected(),
  moveUp: () => editor.moveSelected(-1),
  moveDown: () => editor.moveSelected(1),
  delete: () => editor.removeSelected(),
  deselect: () => editor.select(null),
};

const actions: Record<string, () => void> = {
  ...editActions,
  shortcuts: () => shortcutsDialog.open(),
  new: () => editor.apply(createCharacter()),
  open: () => fileInput.click(),
  save: () => {
    const { character } = editor;
    download(serializeCharacter(character), `${fileName(character.name)}.golem.json`, 'application/json');
    showMessage('Saved.');
  },
  export: async () => {
    try {
      const { character } = editor;
      // Baking the textures takes a second or so: the message shows first.
      showMessage('Exporting…');
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      const mesh = unwrap(finalMesh());
      const { color, normal } = bakeTextures(character, mesh);
      const texture = await encodePng(color);
      const normalTexture = normal && (await encodePng(normal));
      download(exportGlb(mesh, character.name, texture, normalTexture), `${fileName(character.name)}.glb`, 'model/gltf-binary');
      showMessage('Exported.');
    } catch (error) {
      showMessage((error as Error).message, true);
    }
  },
};

const buttons = new Map<string, HTMLButtonElement>();
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-action]')) {
  const action = button.dataset.action as string;
  buttons.set(action, button);
  button.addEventListener('click', () => actions[action]());
}

// The "+ Add part" menu opens right under its button.
addMenu.addEventListener('beforetoggle', (event) => {
  if ((event as ToggleEvent).newState !== 'open') return;
  const { left, bottom } = addButton.getBoundingClientRect();
  addMenu.style.left = `${left}px`;
  addMenu.style.top = `${bottom + 4}px`;
});
for (const item of addMenu.querySelectorAll<HTMLButtonElement>('button[data-kind]')) {
  item.addEventListener('click', () => {
    addMenu.hidePopover();
    editor.addPart(item.dataset.kind as ShapeKind);
  });
}

resolutionSelect.addEventListener('change', scheduleRemesh);

window.addEventListener('keydown', (event) => {
  // While the menu or the shortcuts are open, keys are theirs: Escape closes them rather than deselecting.
  if (addMenu.matches(':popover-open') || shortcutsDialog.element.open) return;
  const target = event.target as HTMLElement;
  if (target.closest('input, select, textarea')) return;
  const action = editActionFor(keymap, event);
  if (!action) return;
  editActions[action]();
  event.preventDefault();
});

// ── Shortcuts ────────────────────────────────────────────────────────────────────────────

/** The tooltips of the toolbar buttons that have a shortcut, which is added to them. */
const BUTTON_TITLES: Partial<Record<EditAction, string>> = {
  undo: 'Undo',
  redo: 'Redo',
  duplicate: 'Duplicate the selected part',
  delete: 'Delete the selected part',
};

let keymap = restoreKeymap();
/** The character each key types, by KeyboardEvent.code, when the browser tells it. */
let layout: ReadonlyMap<string, string> | undefined;

const shortcutsDialog = new ShortcutsDialog($<HTMLDialogElement>('#shortcuts'), {
  get keymap() {
    return keymap;
  },
  changeKeymap: setKeymap,
  label: (binding) => bindingLabel(binding, layout),
});

function restoreKeymap(): Keymap {
  try {
    return parseKeymap(localStorage.getItem(SHORTCUTS_KEY));
  } catch {
    return defaultKeymap();
  }
}

/** Uses new shortcuts, and keeps them for the next visit. */
function setKeymap(next: Keymap): void {
  keymap = next;
  try {
    localStorage.setItem(SHORTCUTS_KEY, serializeKeymap(next));
  } catch {
    // Storage can be full or disabled; the shortcuts then last until the page is closed.
  }
  showShortcuts();
}

/** How the first key of an action reads: an empty string when the action has none. */
function shortcutOf(action: Action): string {
  const first = keymap[action][0];
  return first ? bindingLabel(first, layout) : '';
}

/** Hands the shortcuts to the 3D view, and shows them in the tooltips and in the hint over the view. */
function showShortcuts(): void {
  if (viewport) viewport.keymap = keymap;
  for (const [action, title] of Object.entries(BUTTON_TITLES)) {
    buttons.get(action)!.title = withShortcut(title, shortcutOf(action as EditAction));
  }
  const flyKeys = (['flyForward', 'flyLeft', 'flyBack', 'flyRight'] as const).map(shortcutOf).filter(Boolean).join(' ');
  viewHint.textContent = [
    'Drag to orbit',
    'Middle-drag to pan',
    'Scroll to zoom',
    flyKeys ? `Hold the right button and press ${flyKeys} to fly` : 'Hold the right button to fly',
    'Click a part to select it',
  ].join(' · ');
  panel.render();
}

showShortcuts();
// Chrome and Edge tell which character each key types, so that flying keys read as they are marked.
(navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } }).keyboard
  ?.getLayoutMap()
  .then((map) => {
    layout = map;
    showShortcuts();
  })
  .catch(() => {
    // Without it, flying keys read as on a QWERTY keyboard.
  });

// ── Wiring ───────────────────────────────────────────────────────────────────────────────

function refresh(): void {
  const { character, selectedPart } = editor;
  panel.render();
  // A locked part shows no handles, so that it cannot be dragged.
  viewport?.showPart(selectedPart?.locked ? null : selectedPart);
  scheduleRemesh();
  autosave();
  buttons.get('undo')!.disabled = !editor.canUndo;
  buttons.get('redo')!.disabled = !editor.canRedo;
  buttons.get('duplicate')!.disabled = selectedPart === null;
  buttons.get('delete')!.disabled = selectedPart === null;
  buttons.get('export')!.disabled = character.parts.every((p) => p.hidden || p.carve);
  emptyHint.hidden = viewport === null || character.parts.length > 0;
}

editor.subscribe(refresh);
refresh();
