/** Undo and redo over immutable snapshots. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private present: T;
  private readonly limit: number;

  constructor(initial: T, limit = 200) {
    this.present = initial;
    this.limit = limit;
  }

  get current(): T {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Records a new state and forgets what could be redone. Recording the current state does nothing. */
  push(state: T): void {
    if (state === this.present) return;
    this.past.push(this.present);
    if (this.past.length > this.limit) this.past.shift();
    this.present = state;
    this.future = [];
  }

  undo(): boolean {
    if (this.past.length === 0) return false;
    this.future.push(this.present);
    this.present = this.past.pop() as T;
    return true;
  }

  redo(): boolean {
    if (this.future.length === 0) return false;
    this.past.push(this.present);
    this.present = this.future.pop() as T;
    return true;
  }
}
