import { describe, expect, it } from 'vitest';
import { History } from '../src/core/history';

describe('History', () => {
  it('undoes and redoes in order', () => {
    const h = new History('a');
    h.push('b');
    h.push('c');
    expect(h.undo()).toBe(true);
    expect(h.current).toBe('b');
    expect(h.undo()).toBe(true);
    expect(h.current).toBe('a');
    expect(h.undo()).toBe(false);
    expect(h.redo()).toBe(true);
    expect(h.current).toBe('b');
  });

  it('forgets the redo steps when a new state is recorded', () => {
    const h = new History('a');
    h.push('b');
    h.undo();
    h.push('c');
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBe(false);
    h.undo();
    expect(h.current).toBe('a');
  });

  it('ignores a state identical to the current one', () => {
    const h = new History('a');
    h.push('a');
    expect(h.canUndo).toBe(false);
  });

  it('keeps only the last steps beyond its limit', () => {
    const h = new History(0, 3);
    for (let i = 1; i <= 5; i++) h.push(i);
    let undone = 0;
    while (h.undo()) undone++;
    expect(undone).toBe(3);
    expect(h.current).toBe(2);
  });
});
