import { describe, expect, it } from 'vitest';
import type { ItemPreset, Store } from '../../src/api';
import { createStore } from '../../src/core/store';
import { SHARE_PREFIX } from '../../src/ui/share';
import { openAtStartUp, openShareHash } from '../../src/ui/startup';

const preset = (name: string): ItemPreset => ({ kind: 'tent', shape: 'dome', name, l: 2, w: 2, h: 1.3, color: 0x6f8f72, generic: true });

function shareOf(...names: string[]): string {
  const s = createStore();
  for (const n of names) s.addItem(preset(n));
  return s.toShareString();
}

const names = (store: Store) => store.get().items.map((i) => i.name);
const loader = (encoded: string | null) => (store: Store) => encoded !== null && store.loadShareString(encoded, { fresh: true });

describe('start-up loading', () => {
  it('opens the saved plan with nothing to undo', () => {
    const store = createStore();
    expect(openAtStartUp(store, '', loader(shareOf('我的帳篷')))).toBe('none');
    expect(names(store)).toEqual(['我的帳篷']);
    expect(store.canUndo()).toBe(false);
  });

  it('opens a link over the saved plan so that one undo brings the saved plan back', () => {
    const store = createStore();
    const result = openAtStartUp(store, SHARE_PREFIX + shareOf('朋友的帳篷', '朋友的帳篷 2'), loader(shareOf('我的帳篷')));
    expect(result).toBe('loaded-over-own');
    expect(names(store)).toEqual(['朋友的帳篷', '朋友的帳篷 2']);
    store.undo();
    expect(names(store)).toEqual(['我的帳篷']);
    expect(store.canUndo()).toBe(false);
  });

  it('opens a link fresh when there is no saved plan (or nothing in it) to go back to', () => {
    for (const saved of [null, createStore().toShareString()]) {
      const store = createStore();
      expect(openAtStartUp(store, SHARE_PREFIX + shareOf('朋友的帳篷'), loader(saved))).toBe('loaded');
      expect(names(store)).toEqual(['朋友的帳篷']);
      expect(store.canUndo()).toBe(false);
    }
  });

  it('keeps the saved plan when the link is unreadable', () => {
    const store = createStore();
    expect(openAtStartUp(store, `${SHARE_PREFIX}garbage`, loader(shareOf('我的帳篷')))).toBe('invalid');
    expect(names(store)).toEqual(['我的帳篷']);
    expect(store.canUndo()).toBe(false);
  });

  it('records a link opened while the app is running', () => {
    const store = createStore();
    store.addItem(preset('我的帳篷'));
    expect(openShareHash(store, SHARE_PREFIX + shareOf('朋友的帳篷'), false)).toBe('loaded-over-own');
    store.undo();
    expect(names(store)).toEqual(['我的帳篷']);
    expect(openShareHash(store, '#other', false)).toBe('none');
  });
});
