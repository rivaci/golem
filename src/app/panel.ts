import { choosePattern, type Part, type PartPatch, type Pattern, type Shape } from '../core/character';
import type { Editor } from '../core/editor';
import { handlesOf, moveHandle } from '../core/handles';
import type { EditAction } from '../core/keymap';
import { MATERIAL_PRESETS, presetName } from '../core/materials';
import { PATTERN_KINDS, type PatternKind } from '../core/patterns';
import type { Axis, Vec3 } from '../core/vec3';
import { el, withShortcut } from './dom';

/** Keeps one input in step with the selected part. */
interface Binding {
  input: HTMLInputElement | HTMLSelectElement;
  read(part: Part): string | boolean;
  /** Shown next to a slider. */
  output?: HTMLOutputElement;
}

type ShapeOf<K extends Shape['kind']> = Extract<Shape, { kind: K }>;

const LABELS: Record<Shape['kind'], string> = {
  sphere: 'Sphere',
  capsule: 'Capsule',
  ellipsoid: 'Ellipsoid',
  box: 'Box',
  torus: 'Torus',
};

/** The value of the material menu when the part's material is none of the presets. */
const CUSTOM = 'custom';

/** The value of the pattern menu when the part has none. */
const NONE = 'none';

const PATTERN_LABELS: Record<PatternKind, string> = {
  noise: 'Noise',
  cells: 'Cells',
  stripes: 'Stripes',
};

const AXES: [Axis, string][] = [
  ['x', 'X (side to side)'],
  ['y', 'Y (up and down)'],
  ['z', 'Z (front to back)'],
];

/** The side panel: the character's name, its list of parts, and the properties of the selected part. */
export class Panel {
  private readonly editor: Editor;
  /** The first key of an action, to show in tooltips: an empty string when it has none. */
  private readonly shortcutOf: (action: EditAction) => string;
  private readonly nameInput: HTMLInputElement;
  private readonly list: HTMLUListElement;
  private readonly properties: HTMLElement;
  private bindings: Binding[] = [];
  /** The buttons that move the selected part along the list. */
  private moveButtons: { up: HTMLButtonElement; down: HTMLButtonElement } | null = null;
  /** The part (and kind, and pattern or not) the property form was built for: undefined until the first render. */
  private builtFor: string | null | undefined;

  constructor(root: HTMLElement, editor: Editor, shortcutOf: (action: EditAction) => string) {
    this.editor = editor;
    this.shortcutOf = shortcutOf;
    this.nameInput = el('input', { type: 'text', id: 'character-name', spellcheck: false });
    this.nameInput.addEventListener('change', () => {
      const name = this.nameInput.value.trim() || 'Untitled';
      this.editor.apply({ ...this.editor.character, name });
    });
    this.list = el('ul', { className: 'parts' });
    this.properties = el('section', { className: 'properties' });
    root.append(
      el('label', { className: 'field', htmlFor: 'character-name' }, el('span', {}, 'Character'), this.nameInput),
      el('h2', {}, 'Parts'),
      this.list,
      el('h2', {}, 'Selected part'),
      this.properties,
    );
  }

  render(): void {
    const { character, selectedId, selectedPart } = this.editor;
    if (document.activeElement !== this.nameInput) this.nameInput.value = character.name;

    this.list.replaceChildren(
      ...character.parts.map((part) => {
        const tags = [
          ...(part.carve ? [el('span', { className: 'flag' }, 'carves')] : []),
          ...(part.hidden ? [el('span', { className: 'flag' }, 'hidden')] : []),
          ...(part.locked ? [el('span', { className: 'flag' }, 'locked')] : []),
          ...(part.mirror ? [el('span', { className: 'tag', title: 'Mirrored left/right' }, '⇋')] : []),
        ];
        const button = el(
          'button',
          { type: 'button', className: part.hidden ? 'is-hidden' : '' },
          el('span', { className: 'part-name' }, part.name),
          el('span', { className: 'kind' }, LABELS[part.shape.kind]),
          ...(tags.length > 0 ? [el('span', { className: 'tags' }, ...tags)] : []),
        );
        button.setAttribute('aria-selected', String(part.id === selectedId));
        button.addEventListener('click', () => this.editor.select(part.id));
        return el('li', {}, button);
      }),
    );

    // The form depends on the part, the kind of its shape, and whether it has a pattern.
    const key = selectedPart ? `${selectedPart.id}:${selectedPart.shape.kind}:${selectedPart.pattern !== null}` : null;
    if (key !== this.builtFor) {
      this.buildProperties(selectedPart);
      this.builtFor = key;
    }
    if (selectedPart) {
      for (const binding of this.bindings) {
        const value = binding.read(selectedPart);
        if (binding.output) binding.output.value = String(value);
        if (binding.input === document.activeElement) continue; // don't fight the user's typing or dragging
        if (typeof value === 'boolean') (binding.input as HTMLInputElement).checked = value;
        else binding.input.value = value;
      }
      if (this.moveButtons) {
        const index = character.parts.indexOf(selectedPart);
        this.moveButtons.up.disabled = index === 0;
        this.moveButtons.down.disabled = index === character.parts.length - 1;
        // The shortcuts can change at any time (see shortcuts.ts).
        this.moveButtons.up.title = withShortcut('Move up the list', this.shortcutOf('moveUp'));
        this.moveButtons.down.title = withShortcut('Move down the list', this.shortcutOf('moveDown'));
      }
    }
  }

  private buildProperties(part: Part | null): void {
    this.bindings = [];
    this.moveButtons = null;
    if (!part) {
      this.properties.replaceChildren(el('p', { className: 'hint' }, 'Click the model or a part in the list to edit it.'));
      return;
    }
    const fields: HTMLElement[] = [this.textField('Name', (p) => p.name, (name) => ({ name }))];
    if (part.shape.kind === 'capsule') {
      fields.push(this.pointField('End A', 'a'), this.pointField('End B', 'b'));
    } else {
      fields.push(this.pointField('Center', 'center'));
    }
    fields.push(
      ...this.sizeFields(part.shape.kind),
      this.sliderField('Blend', 0, 0.4, (p) => p.blend, (_, blend) => ({ blend })),
      this.colorField('Color', (p) => p.color, (_, color) => ({ color })),
      this.materialField(),
      this.sliderField('Roughness', 0, 1, (p) => p.roughness, (_, roughness) => ({ roughness })),
      this.sliderField('Metalness', 0, 1, (p) => p.metalness, (_, metalness) => ({ metalness })),
      ...this.patternFields(part),
      this.orderField(),
      this.checkboxField('Carve out of the parts above', (p) => p.carve, (carve) => ({ carve })),
      this.checkboxField('Mirror left/right', (p) => p.mirror, (mirror) => ({ mirror })),
      this.checkboxField('Hidden (left out of the mesh)', (p) => p.hidden, (hidden) => ({ hidden })),
      this.checkboxField('Locked in the 3D view', (p) => p.locked, (locked) => ({ locked })),
    );
    this.properties.replaceChildren(...fields);
  }

  /** The fields that set the size of the shape, which depend on its kind. */
  private sizeFields(kind: Shape['kind']): HTMLElement[] {
    switch (kind) {
      case 'sphere':
        return [this.shapeSlider<'sphere'>('Radius', 0.02, 0.8, (s) => s.radius, (s, radius) => ({ ...s, radius }))];
      case 'capsule':
        return [
          this.shapeSlider<'capsule'>('Radius at A', 0.02, 0.8, (s) => s.radius, (s, radius) => ({ ...s, radius })),
          this.shapeSlider<'capsule'>('Radius at B', 0.02, 0.8, (s) => s.radiusB, (s, radiusB) => ({ ...s, radiusB })),
        ];
      case 'ellipsoid':
        return ['X', 'Y', 'Z'].map((axis, i) =>
          this.shapeSlider<'ellipsoid'>(`Radius ${axis}`, 0.02, 0.8, (s) => s.radii[i], (s, n) => ({
            ...s,
            radii: withComponent(s.radii, i, n),
          })),
        );
      case 'box':
        return [
          ...['Width', 'Height', 'Depth'].map((label, i) =>
            this.shapeSlider<'box'>(label, 0.04, 1.6, (s) => s.size[i], (s, n) => ({
              ...s,
              size: withComponent(s.size, i, n),
            })),
          ),
          this.shapeSlider<'box'>('Rounding', 0, 0.4, (s) => s.rounding, (s, rounding) => ({ ...s, rounding })),
        ];
      case 'torus':
        return [
          this.axisField(),
          this.shapeSlider<'torus'>('Radius', 0.02, 0.8, (s) => s.radius, (s, radius) => ({ ...s, radius })),
          this.shapeSlider<'torus'>('Tube radius', 0.01, 0.4, (s) => s.tube, (s, tube) => ({ ...s, tube })),
        ];
    }
  }

  /**
   * A slider for one dimension of a shape of kind K. The form is rebuilt whenever the selected
   * shape changes kind, so the shape it reads and writes is always of that kind.
   */
  private shapeSlider<K extends Shape['kind']>(
    label: string,
    min: number,
    max: number,
    read: (shape: ShapeOf<K>) => number,
    write: (shape: ShapeOf<K>, value: number) => Shape,
  ): HTMLElement {
    return this.sliderField(
      label,
      min,
      max,
      (p) => read(p.shape as ShapeOf<K>),
      (p, value) => ({ shape: write(p.shape as ShapeOf<K>, value) }),
    );
  }

  /** Which way the hole of a torus runs. */
  private axisField(): HTMLElement {
    const select = el('select', {}, ...AXES.map(([value, label]) => el('option', { value }, label)));
    select.addEventListener('change', () => {
      const shape = this.editor.selectedPart?.shape;
      if (shape?.kind === 'torus') this.editor.updateSelected({ shape: { ...shape, axis: select.value as Axis } });
    });
    this.bindings.push({ input: select, read: (p) => (p.shape as ShapeOf<'torus'>).axis });
    return el('label', { className: 'field' }, el('span', {}, 'Hole along'), select);
  }

  /** A part melts into the parts listed before it, so its place in the list matters. */
  private orderField(): HTMLElement {
    const up = el('button', { type: 'button' }, 'Move up');
    const down = el('button', { type: 'button' }, 'Move down');
    up.addEventListener('click', () => this.editor.moveSelected(-1));
    down.addEventListener('click', () => this.editor.moveSelected(1));
    this.moveButtons = { up, down };
    return el(
      'div',
      { className: 'field' },
      el('span', {}, 'Order in the list'),
      el('div', { className: 'order' }, up, down),
    );
  }

  private textField(label: string, read: (p: Part) => string, patch: (value: string) => PartPatch): HTMLElement {
    const input = el('input', { type: 'text', spellcheck: false });
    input.addEventListener('change', () => this.editor.updateSelected(patch(input.value)));
    this.bindings.push({ input, read });
    return el('label', { className: 'field' }, el('span', {}, label), input);
  }

  /** Three number inputs for one point of the shape; editing them moves the matching handle. */
  private pointField(label: string, key: 'center' | 'a' | 'b'): HTMLElement {
    const inputs = [0, 1, 2].map((axis) => {
      const input = el('input', { type: 'number', step: '0.01', title: 'xyz'[axis] });
      this.bindings.push({ input, read: (p) => format((handlesOf(p.shape)[key] as Vec3)[axis]) });
      return input;
    });
    const commit = () => {
      const part = this.editor.selectedPart;
      const point = inputs.map((input) => Number(input.value));
      if (!part || point.some((n) => !Number.isFinite(n))) return;
      this.editor.updateSelected({ shape: moveHandle(part.shape, key, point as Vec3) });
    };
    for (const input of inputs) input.addEventListener('change', commit);
    return el('div', { className: 'field' }, el('span', {}, label), el('div', { className: 'point' }, ...inputs));
  }

  /** A slider previews while it is dragged, and records one step when released. */
  private sliderField(
    label: string,
    min: number,
    max: number,
    read: (p: Part) => number,
    patch: (p: Part, value: number) => PartPatch,
  ): HTMLElement {
    const input = el('input', { type: 'range', min: String(min), max: String(max), step: '0.005' });
    const output = el('output');
    const apply = (preview: boolean) => {
      const part = this.editor.selectedPart;
      if (part) this.editor.updateSelected(patch(part, Number(input.value)), preview);
    };
    input.addEventListener('input', () => apply(true));
    input.addEventListener('change', () => {
      apply(true);
      this.editor.commitPreview();
    });
    this.bindings.push({ input, output, read: (p) => format(read(p)) });
    return el('label', { className: 'field' }, el('span', {}, label), el('div', { className: 'slider' }, input, output));
  }

  /** Like a slider, the color previews while it is being picked, and records one step once chosen. */
  private colorField(label: string, read: (p: Part) => string, patch: (p: Part, color: string) => PartPatch): HTMLElement {
    const input = el('input', { type: 'color' });
    const apply = () => {
      const part = this.editor.selectedPart;
      if (part) this.editor.updateSelected(patch(part, input.value), true);
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', () => {
      apply();
      this.editor.commitPreview();
    });
    this.bindings.push({ input, read });
    return el('label', { className: 'field' }, el('span', {}, label), input);
  }

  /** A pattern made by code, and once there is one, its color, the size of its features and its relief. */
  private patternFields(part: Part): HTMLElement[] {
    const select = el(
      'select',
      {},
      el('option', { value: NONE }, 'None'),
      ...PATTERN_KINDS.map((kind) => el('option', { value: kind }, PATTERN_LABELS[kind])),
    );
    select.addEventListener('change', () => {
      const selected = this.editor.selectedPart;
      const kind = select.value === NONE ? null : (select.value as PatternKind);
      if (selected) this.editor.updateSelected({ pattern: choosePattern(selected, kind) });
    });
    this.bindings.push({ input: select, read: (p) => p.pattern?.kind ?? NONE });
    const fields = [el('label', { className: 'field' }, el('span', {}, 'Pattern'), select)];
    if (part.pattern === null) return fields;
    // The form is rebuilt when the pattern comes or goes, so the part has one while these show.
    const withPattern = (p: Part, change: Partial<Pattern>): PartPatch => ({ pattern: { ...p.pattern!, ...change } });
    return [
      ...fields,
      this.colorField('Pattern color', (p) => p.pattern!.color, (p, color) => withPattern(p, { color })),
      this.sliderField('Pattern size', 0.02, 0.6, (p) => p.pattern!.scale, (p, scale) => withPattern(p, { scale })),
      this.sliderField('Relief', 0, 1, (p) => p.pattern!.relief, (p, relief) => withPattern(p, { relief })),
    ];
  }

  /** Ready-made materials, which set the roughness and metalness below; "Custom" when neither matches one. */
  private materialField(): HTMLElement {
    const select = el(
      'select',
      {},
      ...MATERIAL_PRESETS.map(({ name }) => el('option', { value: name }, name)),
      el('option', { value: CUSTOM, disabled: true }, 'Custom'),
    );
    select.addEventListener('change', () => {
      const preset = MATERIAL_PRESETS.find(({ name }) => name === select.value);
      if (preset) this.editor.updateSelected({ roughness: preset.roughness, metalness: preset.metalness });
    });
    this.bindings.push({ input: select, read: (p) => presetName(p) ?? CUSTOM });
    return el('label', { className: 'field' }, el('span', {}, 'Material'), select);
  }

  private checkboxField(label: string, read: (p: Part) => boolean, patch: (value: boolean) => PartPatch): HTMLElement {
    const input = el('input', { type: 'checkbox' });
    input.addEventListener('change', () => this.editor.updateSelected(patch(input.checked)));
    this.bindings.push({ input, read });
    return el('label', { className: 'check' }, input, el('span', {}, label));
  }
}

/** A copy of `v` with its component `i` set to `n`. */
function withComponent(v: Vec3, i: number, n: number): Vec3 {
  const copy: Vec3 = [...v];
  copy[i] = n;
  return copy;
}

function format(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}
