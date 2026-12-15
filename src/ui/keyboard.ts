/** Desktop shortcuts. Ignored while typing in a field, which keeps the browser's own undo there. */
import type { Store } from '../api';
import { topViewAxes } from '../scene/camera';
import { duplicateSelected, NUDGE, nudgeSelected, removeSelected, ROTATE_STEP, rotateSelected } from './actions';
import { isEditable } from './dom';

/** Arrow keys move along the ground as seen in the top view (which turns with the pitch): [right, down] steps. */
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function nudge(store: Store, [right, down]: [number, number]): boolean {
  const axes = topViewAxes(store.get().site);
  const dx = (right * axes.right[0] + down * axes.down[0]) * NUDGE;
  const dz = (right * axes.right[1] + down * axes.down[1]) * NUDGE;
  return nudgeSelected(store, dx, dz);
}

export function installKeyboard(store: Store): void {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || isEditable(e.target)) return;
    if (handle(store, e)) e.preventDefault();
  });
}

/** True when the key did something (so the browser default should be suppressed). */
function handle(store: Store, e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z' && e.shiftKey) store.redo();
    else if (key === 'z') store.undo();
    else if (key === 'y' && e.ctrlKey) store.redo();
    else if (key === 'd') return duplicateSelected(store);
    else return false;
    return true;
  }
  if (key === 'r') return rotateSelected(store, e.shiftKey ? -ROTATE_STEP : ROTATE_STEP);
  if (e.key === 'Delete' || e.key === 'Backspace') return removeSelected(store);
  if (Object.hasOwn(ARROWS, e.key)) return nudge(store, ARROWS[e.key]);
  if (e.key === 'Escape' && store.selectedId() !== null) {
    store.select(null);
    return true;
  }
  return false;
}
