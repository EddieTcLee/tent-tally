import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSavedPlan, savePlan } from '../../src/core/persist';
import { createStore } from '../../src/core/store';

afterEach(() => vi.unstubAllGlobals());

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('persist', () => {
  it('saves the share string and loads it back', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    const store = createStore();
    store.addItem({ kind: 'tent', shape: 'bell', name: '鐘型帳', l: 4, w: 4, h: 2.5, color: 0x6f8f72, generic: true });
    savePlan(store);
    expect(storage.data.get('tent-tally.plan.v1')).toBe(store.toShareString());

    const restored = createStore();
    expect(loadSavedPlan(restored)).toBe(true);
    expect(restored.get().items.map((i) => i.name)).toEqual(['鐘型帳']);
  });

  it('loads the saved plan as the starting point, so one undo cannot wipe it', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    const store = createStore();
    store.addItem({ kind: 'tent', shape: 'dome', name: '圓頂帳', l: 2.7, w: 2.7, h: 1.7, color: 0x6f8f72, generic: true });
    savePlan(store);

    const restored = createStore();
    expect(loadSavedPlan(restored)).toBe(true);
    expect(restored.canUndo()).toBe(false);
    restored.undo();
    expect(restored.get().items.map((i) => i.name)).toEqual(['圓頂帳']);
    savePlan(restored);
    expect(storage.data.get('tent-tally.plan.v1')).toBe(store.toShareString());
  });

  it('returns false when nothing or garbage is saved', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    expect(loadSavedPlan(createStore())).toBe(false);
    storage.data.set('tent-tally.plan.v1', 'not a plan');
    expect(loadSavedPlan(createStore())).toBe(false);
  });

  it('never throws when storage is full, blocked or missing', () => {
    const fail = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
    expect(() => savePlan(createStore())).not.toThrow();
    expect(loadSavedPlan(createStore())).toBe(false);

    vi.stubGlobal('localStorage', undefined);
    expect(() => savePlan(createStore())).not.toThrow();
    expect(loadSavedPlan(createStore())).toBe(false);
  });
});
