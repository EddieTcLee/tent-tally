/** Keeps the plan across visits in localStorage. Storage may be missing, disabled or full; none of that throws. */
import type { Store } from '../api';

const STORAGE_KEY = 'tent-tally.plan.v1';

export function savePlan(store: Store): void {
  try {
    localStorage.setItem(STORAGE_KEY, store.toShareString());
  } catch {
    // Nothing useful to do: the plan simply won't survive a reload.
  }
}

/**
 * Loads the saved plan into `store` as its starting point (undo history emptied, so Ctrl+Z can't
 * swap it for an empty plan); false when there is none or it is unreadable.
 */
export function loadSavedPlan(store: Store): boolean {
  let saved: string | null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    return false;
  }
  return saved !== null && store.loadShareString(saved, { fresh: true });
}
