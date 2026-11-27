/**
 * Immutable Command History Stack Engine (Undo / Redo)
 * Powers Ctrl+Z / Ctrl+Shift+Z Kanban, Gantt, and Issue Drawer editing with bounded depth.
 */

export interface HistoryEntry<T> {
  state: T;
  label: string;
  timestampIso: string;
}

export interface UndoStack<T> {
  past: HistoryEntry<T>[];
  present: HistoryEntry<T>;
  future: HistoryEntry<T>[];
  maxDepth: number;
}

export function createUndoStack<T>(
  initialState: T,
  maxDepth = 50,
  initialLabel = 'Initial snapshot'
): UndoStack<T> {
  const safeMax = Math.max(1, Math.floor(maxDepth));
  return {
    past: [],
    present: {
      state: initialState,
      label: initialLabel,
      timestampIso: new Date().toISOString(),
    },
    future: [],
    maxDepth: safeMax,
  };
}

export function pushSnapshot<T>(
  stack: UndoStack<T>,
  nextState: T,
  label: string,
  timestampIso = new Date().toISOString()
): UndoStack<T> {
  const nextPast = [...stack.past, stack.present];
  const trimmedPast =
    nextPast.length > stack.maxDepth
      ? nextPast.slice(nextPast.length - stack.maxDepth)
      : nextPast;

  return {
    past: trimmedPast,
    present: {
      state: nextState,
      label,
      timestampIso,
    },
    future: [],
    maxDepth: stack.maxDepth,
  };
}

export function canUndo<T>(stack: UndoStack<T>): boolean {
  return stack.past.length > 0;
}

export function canRedo<T>(stack: UndoStack<T>): boolean {
  return stack.future.length > 0;
}

export function getUndoLabel<T>(stack: UndoStack<T>): string | null {
  return stack.past.length > 0 ? stack.present.label : null;
}

export function getRedoLabel<T>(stack: UndoStack<T>): string | null {
  return stack.future.length > 0 ? stack.future[0].label : null;
}

export function undoSnapshot<T>(stack: UndoStack<T>): {
  stack: UndoStack<T>;
  changed: boolean;
  revertedLabel: string | null;
} {
  if (stack.past.length === 0) {
    return { stack, changed: false, revertedLabel: null };
  }

  const previous = stack.past[stack.past.length - 1];
  const remainingPast = stack.past.slice(0, -1);

  return {
    changed: true,
    revertedLabel: stack.present.label,
    stack: {
      past: remainingPast,
      present: previous,
      future: [stack.present, ...stack.future],
      maxDepth: stack.maxDepth,
    },
  };
}

export function redoSnapshot<T>(stack: UndoStack<T>): {
  stack: UndoStack<T>;
  changed: boolean;
  reappliedLabel: string | null;
} {
  if (stack.future.length === 0) {
    return { stack, changed: false, reappliedLabel: null };
  }

  const next = stack.future[0];
  const remainingFuture = stack.future.slice(1);
  const nextPast = [...stack.past, stack.present];
  const trimmedPast =
    nextPast.length > stack.maxDepth
      ? nextPast.slice(nextPast.length - stack.maxDepth)
      : nextPast;

  return {
    changed: true,
    reappliedLabel: next.label,
    stack: {
      past: trimmedPast,
      present: next,
      future: remainingFuture,
      maxDepth: stack.maxDepth,
    },
  };
}

export function replacePresentWithoutHistory<T>(
  stack: UndoStack<T>,
  syncedState: T,
  label = 'Remote multi-tab sync'
): UndoStack<T> {
  return {
    ...stack,
    present: {
      state: syncedState,
      label,
      timestampIso: new Date().toISOString(),
    },
  };
}
