import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { describe, expect, it } from 'vitest';
import type { ItemPreset, Store } from '../../src/api';
import { createStore } from '../../src/core/store';
import { attachPointerInput } from '../../src/scene/interaction';

const TENT: ItemPreset = { kind: 'tent', shape: 'dome', name: '圓頂帳', l: 2, w: 2, h: 1.3, color: 0x6f8f72, generic: true };

/** Drives attachPointerInput with fake pointer events; 1 CSS px = 1 cm on the ground. */
function rig(store: Store, itemId: number) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const container = { addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn), removeEventListener() {} };
  const canvas = { setPointerCapture() {}, dispatchEvent() {}, style: {} as Record<string, string> };
  const controls = { enabled: true };
  attachPointerInput(
    container as unknown as HTMLElement,
    canvas as unknown as HTMLCanvasElement,
    controls as unknown as OrbitControls,
    store,
    { pickAt: () => itemId, groundAt: (x, y) => [x / 100, y / 100] },
  );
  const fire = (type: string, x: number, y: number) =>
    handlers[type]({ target: canvas, isTrusted: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, stopPropagation() {} });
  return { fire };
}

describe('item drag', () => {
  it('commits a finished drag as one undo step', () => {
    const store = createStore();
    const tent = store.addItem(TENT);
    const { fire } = rig(store, tent.id);
    fire('pointerdown', 0, 0);
    fire('pointermove', 50, 0);
    fire('pointermove', 100, 0);
    fire('pointerup', 100, 0);
    expect(store.get().items[0].x).toBeCloseTo(tent.x + 1, 6);
    store.undo();
    expect(store.get().items[0].x).toBe(tent.x);
  });

  it('an abandoned drag leaves the plan, the undo history and redo exactly as they were', () => {
    const store = createStore();
    const tent = store.addItem(TENT);
    store.updateItem(tent.id, { rot: 30 });
    store.undo(); // something to redo
    const before = store.get();
    const { fire } = rig(store, tent.id);
    fire('pointerdown', 0, 0);
    fire('pointermove', 100, 0);
    expect(store.get().items[0].x).not.toBe(tent.x);
    fire('pointercancel', 100, 0);

    expect(store.get()).toBe(before);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(store.get().items[0].rot).toBe(30);
    store.undo();
    store.undo(); // the add: nothing else was recorded in between
    expect(store.get().items).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('a drag already cancelled by undo is not cancelled twice', () => {
    const store = createStore();
    const tent = store.addItem(TENT);
    store.updateItem(tent.id, { rot: 30 });
    const { fire } = rig(store, tent.id);
    fire('pointerdown', 0, 0);
    fire('pointermove', 100, 0);
    store.undo(); // Ctrl+Z mid-drag cancels the gesture
    fire('pointercancel', 100, 0);
    expect(store.get().items[0].rot).toBe(30); // the rotation step is still there
  });
});
