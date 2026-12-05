import './style.css';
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
import { meshCharacter, type Mesh } from '../core/mesher';
import { Panel } from './panel';
import { Viewport } from './viewport';

const STORAGE_KEY = 'golem.character';
const FLY_SPEED_KEY = 'golem.flySpeed';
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

const viewport = startViewport();
const panel = new Panel($('#panel'), editor);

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
    const start = performance.now();
    const mesh = meshCharacter(character, resolution);
    meshed = { character, resolution, mesh, ms: performance.now() - start };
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

const actions: Record<string, () => void> = {
  duplicate: () => editor.duplicateSelected(),
  delete: () => editor.removeSelected(),
  undo: () => editor.undo(),
  redo: () => editor.redo(),
  new: () => editor.apply(createCharacter()),
  open: () => fileInput.click(),
  save: () => {
    const { character } = editor;
    download(serializeCharacter(character), `${fileName(character.name)}.golem.json`, 'application/json');
    showMessage('Saved.');
  },
  export: () => {
    try {
      const { character } = editor;
      download(exportGlb(finalMesh(), character.name), `${fileName(character.name)}.glb`, 'model/gltf-binary');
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
  // While the menu is open, Escape closes it rather than deselecting.
  if (addMenu.matches(':popover-open')) return;
  const target = event.target as HTMLElement;
  if (target.closest('input, select, textarea')) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (ctrl && key === 'z' && !event.shiftKey) editor.undo();
  else if (ctrl && (key === 'y' || (key === 'z' && event.shiftKey))) editor.redo();
  else if (ctrl && key === 'd') editor.duplicateSelected();
  else if (event.altKey && event.key === 'ArrowUp') editor.moveSelected(-1);
  else if (event.altKey && event.key === 'ArrowDown') editor.moveSelected(1);
  else if (!ctrl && (event.key === 'Delete' || event.key === 'Backspace')) editor.removeSelected();
  else if (event.key === 'Escape') editor.select(null);
  else return;
  event.preventDefault();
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
