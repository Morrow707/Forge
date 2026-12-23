// UNDO AND REDO FOR THE REVIEW EDITOR (2026-12-22). Scott: "be able to edit everything, give me
// an undo button too". The editor holds the whole event log in memory and saves it whole, so a
// step back is the previous log. Pure: no React, no clock.
//
// Every change the coach makes is one entry, whatever it was: a new mark, a mark moved or
// deleted, the view turned, everything cleared. Undo after Clear brings every mark back.

export type History<T> = { past: T[]; present: T; future: T[] };

/** Steps kept. A review is a few hundred marks; a few hundred snapshots of that is small. */
export const HISTORY_LIMIT = 200;

export function startHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** A new state. Anything that had been undone can no longer be redone: the coach went another way. */
export function commit<T>(h: History<T>, next: T, limit = HISTORY_LIMIT): History<T> {
  if (next === h.present) return h;
  const past = [...h.past, h.present];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, present: next, future: [] };
}

export function canUndo<T>(h: History<T>): boolean {
  return h.past.length > 0;
}

export function canRedo<T>(h: History<T>): boolean {
  return h.future.length > 0;
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** Replaces the present state without adding a step: one zoom gesture is many small changes and
 * one undo. */
export function amend<T>(h: History<T>, next: T): History<T> {
  return { past: h.past, present: next, future: [] };
}
