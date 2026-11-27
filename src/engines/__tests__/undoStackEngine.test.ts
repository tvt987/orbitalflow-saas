import { describe, expect, it } from 'vitest';
import {
  canRedo,
  canUndo,
  createUndoStack,
  getRedoLabel,
  getUndoLabel,
  pushSnapshot,
  redoSnapshot,
  replacePresentWithoutHistory,
  undoSnapshot,
} from '../undoStackEngine';

describe('undoStackEngine', () => {
  it('initializes with empty past/future and reports cannot undo/redo', () => {
    const stack = createUndoStack(['A'], 20, 'Seed');
    expect(stack.present.state).toEqual(['A']);
    expect(stack.present.label).toBe('Seed');
    expect(canUndo(stack)).toBe(false);
    expect(canRedo(stack)).toBe(false);
    expect(getUndoLabel(stack)).toBeNull();
    expect(getRedoLabel(stack)).toBeNull();
  });

  it('pushes snapshots immutably and enables undo', () => {
    const s0 = createUndoStack(1, 10, 'Init');
    const s1 = pushSnapshot(s0, 2, 'Move ACM-104');
    const s2 = pushSnapshot(s1, 3, 'Resize ACM-104');

    expect(s0.present.state).toBe(1);
    expect(s2.present.state).toBe(3);
    expect(s2.past.length).toBe(2);
    expect(canUndo(s2)).toBe(true);
    expect(getUndoLabel(s2)).toBe('Resize ACM-104');
  });

  it('undoes step-by-step and restores exact previous snapshots', () => {
    let stack = createUndoStack('v0', 10, 'Init');
    stack = pushSnapshot(stack, 'v1', 'Step 1');
    stack = pushSnapshot(stack, 'v2', 'Step 2');

    const u1 = undoSnapshot(stack);
    expect(u1.changed).toBe(true);
    expect(u1.revertedLabel).toBe('Step 2');
    expect(u1.stack.present.state).toBe('v1');
    expect(canRedo(u1.stack)).toBe(true);
    expect(getRedoLabel(u1.stack)).toBe('Step 2');

    const u2 = undoSnapshot(u1.stack);
    expect(u2.changed).toBe(true);
    expect(u2.revertedLabel).toBe('Step 1');
    expect(u2.stack.present.state).toBe('v0');
    expect(canUndo(u2.stack)).toBe(false);
  });

  it('redoes undone snapshots cleanly in order', () => {
    let stack = createUndoStack('v0', 10, 'Init');
    stack = pushSnapshot(stack, 'v1', 'Step 1');
    stack = pushSnapshot(stack, 'v2', 'Step 2');

    stack = undoSnapshot(stack).stack;
    stack = undoSnapshot(stack).stack;

    const r1 = redoSnapshot(stack);
    expect(r1.changed).toBe(true);
    expect(r1.reappliedLabel).toBe('Step 1');
    expect(r1.stack.present.state).toBe('v1');

    const r2 = redoSnapshot(r1.stack);
    expect(r2.changed).toBe(true);
    expect(r2.reappliedLabel).toBe('Step 2');
    expect(r2.stack.present.state).toBe('v2');
    expect(canRedo(r2.stack)).toBe(false);
  });

  it('truncates future redo stack when a new mutation is pushed after undo', () => {
    let stack = createUndoStack('v0', 10, 'Init');
    stack = pushSnapshot(stack, 'v1', 'Step 1');
    stack = pushSnapshot(stack, 'v2', 'Step 2');
    stack = undoSnapshot(stack).stack;
    expect(canRedo(stack)).toBe(true);

    const branched = pushSnapshot(stack, 'v1-branch', 'Alternative Edit');
    expect(branched.present.state).toBe('v1-branch');
    expect(canRedo(branched)).toBe(false);
    expect(branched.future).toHaveLength(0);
  });

  it('enforces maxDepth bound by evicting oldest snapshots', () => {
    let stack = createUndoStack(0, 3, 'Init');
    stack = pushSnapshot(stack, 1, 'S1');
    stack = pushSnapshot(stack, 2, 'S2');
    stack = pushSnapshot(stack, 3, 'S3');
    stack = pushSnapshot(stack, 4, 'S4');

    expect(stack.past.length).toBe(3);
    expect(stack.past.map((e) => e.state)).toEqual([1, 2, 3]);
    expect(stack.present.state).toBe(4);
  });

  it('returns changed=false safely when undoing/redoing at empty boundaries', () => {
    const stack = createUndoStack('only', 5);
    const u = undoSnapshot(stack);
    const r = redoSnapshot(stack);
    expect(u.changed).toBe(false);
    expect(u.revertedLabel).toBeNull();
    expect(r.changed).toBe(false);
    expect(r.reappliedLabel).toBeNull();
  });

  it('replaces present state for remote BroadcastChannel sync without polluting undo history', () => {
    let stack = createUndoStack('local-0', 10, 'Init');
    stack = pushSnapshot(stack, 'local-1', 'Local Move');

    const synced = replacePresentWithoutHistory(stack, 'remote-2', 'Remote Move');
    expect(synced.present.state).toBe('remote-2');
    expect(synced.past.length).toBe(1);
    expect(synced.past[0].state).toBe('local-0');
  });
});
