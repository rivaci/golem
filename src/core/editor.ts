import {
  addPart,
  duplicatePart,
  movePart,
  removePart,
  updatePart,
  type Character,
  type Part,
  type PartPatch,
  type ShapeKind,
} from './character';
import { History } from './history';

/**
 * An editing session: the character and its undo history, the selected part, and an optional
 * draft, a change shown while a slider or a handle is being dragged but not recorded yet.
 * It knows nothing about the DOM, so the whole editing logic can be tested.
 */
export class Editor {
  private history: History<Character>;
  private draft: Character | null = null;
  private selected: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(initial: Character) {
    this.history = new History(initial);
  }

  /** The character to show: the draft if there is one, else the last recorded version. */
  get character(): Character {
    return this.draft ?? this.history.current;
  }

  get selectedId(): string | null {
    return this.selected;
  }

  get selectedPart(): Part | null {
    return this.character.parts.find((p) => p.id === this.selected) ?? null;
  }

  get isPreviewing(): boolean {
    return this.draft !== null;
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  select(id: string | null): void {
    if (id === this.selected) return;
    this.selected = id;
    this.emit();
  }

  /** Records a new version of the character, as one undo step. */
  apply(character: Character): void {
    this.draft = null;
    this.history.push(character);
    this.dropMissingSelection();
    this.emit();
  }

  /**
   * Replaces the whole character, as one undo step. Its ids have nothing to do with the
   * current ones, so nothing stays selected.
   */
  open(character: Character): void {
    this.selected = null;
    this.apply(character);
  }

  addPart(kind: ShapeKind): void {
    const { character, id } = addPart(this.history.current, kind);
    this.selected = id;
    this.apply(character);
  }

  /** Copies the selected part, and selects the copy. */
  duplicateSelected(): void {
    if (this.selected === null) return;
    const { character, id } = duplicatePart(this.history.current, this.selected);
    this.selected = id;
    this.apply(character);
  }

  /** Moves the selected part `by` places along the list. At either end, nothing is recorded. */
  moveSelected(by: number): void {
    if (this.selected === null) return;
    this.apply(movePart(this.history.current, this.selected, by));
  }

  removeSelected(): void {
    if (this.selected === null) return;
    this.apply(removePart(this.history.current, this.selected));
  }

  /** Changes the selected part. With `preview`, the change is shown but recorded only by `commitPreview`. */
  updateSelected(patch: PartPatch, preview = false): void {
    if (this.selectedPart === null) return;
    const next = updatePart(this.character, this.selected as string, patch);
    if (preview) {
      this.draft = next;
      this.emit();
    } else {
      this.apply(next);
    }
  }

  commitPreview(): void {
    if (this.draft !== null) this.apply(this.draft);
  }

  cancelPreview(): void {
    if (this.draft === null) return;
    this.draft = null;
    this.emit();
  }

  undo(): void {
    this.draft = null;
    if (this.history.undo()) this.dropMissingSelection();
    this.emit();
  }

  redo(): void {
    this.draft = null;
    if (this.history.redo()) this.dropMissingSelection();
    this.emit();
  }

  private dropMissingSelection(): void {
    if (this.selected !== null && !this.history.current.parts.some((p) => p.id === this.selected)) {
      this.selected = null;
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
