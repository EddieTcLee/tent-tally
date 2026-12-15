/**
 * Pointer gestures on the canvas (mouse, touch, pen):
 *   - press on an item: select it and drag it over the ground, camera held still;
 *   - tap on empty ground: clear the selection; drag on empty ground: orbit (OrbitControls);
 *   - a second finger always goes to the camera (pinch / two-finger pan), cancelling an item drag.
 *
 * Listens on the container in the capture phase so it sees every press before OrbitControls (which
 * listens on the canvas) and can keep presses on items away from it.
 */
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Plan, Pt, Store } from '../api';

/** Drag positions snap to 5 cm. */
const SNAPS_PER_METRE = 20;
/** Movement (CSS px) below which a press is still a tap. */
const SLOP: Record<string, number> = { mouse: 3, pen: 6, touch: 8 };

export interface PointerTargets {
  /** Item under the pointer, if any. */
  pickAt(clientX: number, clientY: number, pointerType: string): number | null;
  /** World [x, z] on the ground under the pointer; null when the ray misses the ground. */
  groundAt(clientX: number, clientY: number): Pt | null;
}

interface Drag {
  id: number;
  pointerId: number;
  pointerType: string;
  /** Item centre minus the grabbed ground point. */
  grab: Pt;
  pressedAt: Pt;
  moving: boolean;
  /** A transient update went out, so the gesture must be finished in the store. */
  sent: boolean;
  /** The plan after our latest transient update. */
  plan: Plan | null;
}

export function attachPointerInput(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  controls: OrbitControls,
  store: Store,
  targets: PointerTargets,
): () => void {
  const pointers = new Map<number, Pt>();
  let drag: Drag | null = null;
  let tap: { pointerId: number; at: Pt } | null = null;

  const slop = (type: string) => SLOP[type] ?? SLOP.touch;
  const moved = (from: Pt, e: PointerEvent) => Math.hypot(e.clientX - from[0], e.clientY - from[1]);
  const itemById = (id: number) => store.get().items.find((it) => it.id === id);

  function onDown(e: PointerEvent) {
    if (e.target !== canvas || !e.isTrusted) return;
    const others = pointers.size;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    tap = null;

    if (drag) {
      // Second finger: the gesture belongs to the camera now, including the finger already down.
      const first = drag;
      endDrag(false);
      handToCamera(first);
      return;
    }
    if (others > 0 || e.button !== 0) return;

    const id = targets.pickAt(e.clientX, e.clientY, e.pointerType);
    if (id === null) {
      tap = { pointerId: e.pointerId, at: [e.clientX, e.clientY] };
      return;
    }
    e.stopPropagation(); // OrbitControls never sees this press
    store.select(id);
    const item = itemById(id);
    const ground = targets.groundAt(e.clientX, e.clientY);
    if (!item || !ground) return;
    drag = {
      id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      grab: [item.x - ground[0], item.z - ground[1]],
      pressedAt: [e.clientX, e.clientY],
      moving: false,
      sent: false,
      plan: null,
    };
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  }

  function onMove(e: PointerEvent) {
    if (!e.isTrusted) return;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (tap?.pointerId === e.pointerId && moved(tap.at, e) > slop(e.pointerType)) tap = null;

    if (drag?.pointerId === e.pointerId) {
      if (!drag.moving && moved(drag.pressedAt, e) <= slop(e.pointerType)) return;
      drag.moving = true;
      const ground = targets.groundAt(e.clientX, e.clientY);
      const item = itemById(drag.id);
      if (!ground || !item) return;
      const x = snap(ground[0] + drag.grab[0]);
      const z = snap(ground[1] + drag.grab[1]);
      if (x === item.x && z === item.z) return;
      const before = store.get();
      store.updateItem(drag.id, { x, z }, { transient: true });
      if (store.get() === before) return; // clamped to where it already was: nothing went out
      drag.sent = true;
      drag.plan = store.get();
    } else if (pointers.size === 0 && e.pointerType === 'mouse' && e.target === canvas) {
      canvas.style.cursor = targets.pickAt(e.clientX, e.clientY, 'mouse') === null ? '' : 'grab';
    }
  }

  function onUp(e: PointerEvent) {
    if (!e.isTrusted || !pointers.delete(e.pointerId)) return;
    if (drag?.pointerId === e.pointerId) endDrag(true);
    if (tap?.pointerId === e.pointerId) {
      tap = null;
      store.select(null);
    }
  }

  function onCancel(e: PointerEvent) {
    if (!e.isTrusted || !pointers.delete(e.pointerId)) return;
    if (drag?.pointerId === e.pointerId) endDrag(false);
    if (tap?.pointerId === e.pointerId) tap = null;
  }

  /**
   * Ends an item drag. Kept: the final position is committed as one undo step. Abandoned: the
   * store's open gesture is cancelled with undo(), which puts the pre-drag plan back without
   * recording a step or touching redo.
   */
  function endDrag(keep: boolean) {
    if (!drag) return;
    const { id, sent, plan } = drag;
    drag = null;
    controls.enabled = true;
    canvas.style.cursor = '';
    if (!sent) return;
    if (keep) {
      const item = itemById(id);
      if (item) store.updateItem(id, { x: item.x, z: item.z });
    } else if (store.get() === plan) {
      // Still the plan our last transient update made, so the gesture is still open. (If anything
      // committed or undid meanwhile, the gesture is already closed and undo() would eat a real step.)
      store.undo();
    }
  }

  /**
   * OrbitControls never saw the dragging finger go down; replay that press so it tracks both
   * fingers when the real second press reaches it right after this.
   */
  function handToCamera(first: Drag) {
    const at = pointers.get(first.pointerId);
    if (!at) return;
    canvas.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: first.pointerId,
        pointerType: first.pointerType,
        isPrimary: true,
        clientX: at[0],
        clientY: at[1],
        button: 0,
        buttons: 1,
        bubbles: true,
      }),
    );
  }

  const options = { capture: true };
  container.addEventListener('pointerdown', onDown, options);
  container.addEventListener('pointermove', onMove, options);
  container.addEventListener('pointerup', onUp, options);
  container.addEventListener('pointercancel', onCancel, options);
  return () => {
    endDrag(false);
    container.removeEventListener('pointerdown', onDown, options);
    container.removeEventListener('pointermove', onMove, options);
    container.removeEventListener('pointerup', onUp, options);
    container.removeEventListener('pointercancel', onCancel, options);
  };
}

function snap(v: number): number {
  return Math.round(v * SNAPS_PER_METRE) / SNAPS_PER_METRE;
}
