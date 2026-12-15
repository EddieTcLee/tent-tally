import { describe, expect, it, vi } from 'vitest';
import type { ChangeKind, Item, ItemPreset, Plan } from '../../src/api';
import { checkPlan } from '../../src/core/check';
import { DEFAULT_PLAN, MAX_ITEMS, createStore } from '../../src/core/store';
import { shareString } from './helpers';

const dome: ItemPreset = { kind: 'tent', shape: 'dome', name: '圓頂帳', l: 2.7, w: 2.7, h: 1.7, color: 0x6f8f72, generic: true };
const car: ItemPreset = { kind: 'car', shape: 'suv', name: '休旅車', l: 4.7, w: 1.85, h: 1.7, color: 0x7b8794, generic: true };
const tarp: ItemPreset = { kind: 'tarp', shape: 'hexa', name: '六角天幕', l: 5.7, w: 5, h: 2.8, color: 0xc8b48c, generic: true };

function recordChanges(store: ReturnType<typeof createStore>) {
  const changes: ChangeKind[] = [];
  store.subscribe((_, change) => changes.push(change));
  return changes;
}

describe('createStore', () => {
  it('starts from an empty 8 × 5 m grass pitch with a 0.5 m rope margin', () => {
    const store = createStore();
    expect(store.get()).toEqual({ site: { l: 8, w: 5, surface: 'grass' }, items: [], ropeMargin: 0.5 });
    expect(store.get()).toBe(DEFAULT_PLAN);
    expect(store.canUndo()).toBe(false);
  });

  it('notifies listeners until they unsubscribe', () => {
    const store = createStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.addItem(dome);
    expect(listener).toHaveBeenCalledWith(store.get(), 'items');
    unsubscribe();
    store.addItem(dome);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands out deep-frozen plans, so nothing can change history in place', () => {
    expect(Object.isFrozen(DEFAULT_PLAN)).toBe(true);
    expect(Object.isFrozen(DEFAULT_PLAN.site)).toBe(true);
    expect(Object.isFrozen(DEFAULT_PLAN.items)).toBe(true);

    const store = createStore();
    const added = store.addItem(dome);
    const snapshot = store.get();
    store.updateItem(added.id, { x: 1 }, { transient: true });
    for (const plan of [snapshot, store.get()]) {
      expect(Object.isFrozen(plan)).toBe(true);
      expect(Object.isFrozen(plan.site)).toBe(true);
      expect(Object.isFrozen(plan.items)).toBe(true);
      for (const item of plan.items) expect(Object.isFrozen(item)).toBe(true);
    }
    expect(Object.isFrozen(added)).toBe(true);
    // Test files are ES modules, hence strict mode: writing to a frozen object throws.
    expect(() => {
      (snapshot.items[0] as { x: number }).x = 5;
    }).toThrow(TypeError);
    expect(() => (snapshot.items as unknown[]).push(added)).toThrow(TypeError);
    expect(() => {
      (DEFAULT_PLAN.site as { l: number }).l = 99;
    }).toThrow(TypeError);

    store.updateItem(added.id, { x: 1 });
    store.undo();
    expect(store.get().items[0].x).toBe(0);
    expect(createStore().get().site.l).toBe(8);
  });

  it('returns a new plan object after every change and leaves old snapshots untouched', () => {
    const store = createStore();
    const before = store.get();
    const added = store.addItem(dome);
    const afterAdd = store.get();
    expect(afterAdd).not.toBe(before);
    store.updateItem(added.id, { x: 1 }, { transient: true });
    expect(store.get()).not.toBe(afterAdd);
    expect(afterAdd.items[0].x).toBe(0);
  });
});

describe('addItem', () => {
  it('copies the preset, puts the first item at the centre and selects it', () => {
    const store = createStore();
    const item = store.addItem({ ...dome, catalogId: 'snowpeak-amenity' });
    expect(item).toMatchObject({ kind: 'tent', shape: 'dome', name: '圓頂帳', l: 2.7, w: 2.7, h: 1.7, x: 0, z: 0, rot: 0 });
    expect(item.catalogId).toBe('snowpeak-amenity');
    expect(store.selectedId()).toBe(item.id);
    expect(store.get().items).toEqual([item]);
  });

  it('finds a free spot next to what is already there', () => {
    const store = createStore();
    store.addItem(dome); // 2.7 m square at the centre of the 8 × 5 m pitch
    // 2.1 × 1.3: does not fit above or below the dome, so goes beside it on the nearest grid point
    const small = store.addItem({ ...dome, name: '小型帳', l: 2.1, w: 1.3 });
    expect(small).toMatchObject({ x: 2.5, z: 0 });
    // Nearest free points 2 m out, taken counter-clockwise from +X as seen from above: (0, −2) is first
    const chair = store.addItem({ ...car, kind: 'chair', shape: '', name: '露營椅', l: 0.6, w: 0.55 });
    expect(chair).toMatchObject({ x: 0, z: -2 });
    expect(checkPlan({ ...store.get(), ropeMargin: 0 }).status).toBe('ok');
  });

  it('puts a tarp over the centre even when the ground is taken', () => {
    const store = createStore();
    store.addItem(dome);
    expect(store.addItem(tarp)).toMatchObject({ x: 0, z: 0 });
  });

  it('falls back to the centre when nothing fits', () => {
    const store = createStore({ ...DEFAULT_PLAN, site: { l: 3, w: 3, surface: 'deck' } });
    store.addItem(dome);
    expect(store.addItem(dome)).toMatchObject({ x: 0, z: 0 });
  });

  it('never reuses an id, even after undo', () => {
    const store = createStore();
    const first = store.addItem(dome);
    store.undo();
    expect(store.addItem(dome).id).not.toBe(first.id);
  });
});

describe('updateItem', () => {
  it('clamps sizes, normalises rotation and ignores non-finite numbers', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    store.updateItem(id, { l: 100, w: 0.01, h: Number.NaN, rot: -90 });
    expect(store.get().items[0]).toMatchObject({ l: 30, w: 0.2, h: 1.7, rot: 270 });
    store.updateItem(id, { rot: 725, x: Number.POSITIVE_INFINITY });
    expect(store.get().items[0]).toMatchObject({ rot: 5, x: 0 });
  });

  it('keeps items within 5 m of the pitch', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    store.updateItem(id, { x: 1000, z: -1000 });
    expect(store.get().items[0]).toMatchObject({ x: 9, z: -7.5 });
  });

  it('rejects a shape from another kind and can clear the catalogue id', () => {
    const store = createStore();
    const { id } = store.addItem({ ...dome, catalogId: 'x' });
    store.updateItem(id, { shape: 'hexa', name: '我的帳篷', catalogId: undefined });
    const item = store.get().items[0];
    expect(item.shape).toBe('dome');
    expect(item.name).toBe('我的帳篷');
    expect('catalogId' in item).toBe(false);
  });

  it('records nothing for a no-op edit or an unknown id', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    const changes = recordChanges(store);
    store.updateItem(id, { x: 0 });
    store.updateItem(999, { x: 1 });
    expect(changes).toEqual([]);
  });
});

describe('undo / redo', () => {
  it('steps back and forth through committed changes', () => {
    const store = createStore();
    const changes = recordChanges(store);
    const { id } = store.addItem(dome);
    store.updateItem(id, { x: 1 });
    store.updateItem(id, { x: 2 });
    store.undo();
    expect(store.get().items[0].x).toBe(1);
    store.undo();
    expect(store.get().items[0].x).toBe(0);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(store.get().items[0].x).toBe(1);
    expect(changes).toEqual(['items', 'items', 'items', 'all', 'all', 'all']);

    store.updateItem(id, { z: 1 });
    expect(store.canRedo()).toBe(false);
  });

  it('turns a transient drag into a single step back to the pre-drag position', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    const changes = recordChanges(store);
    for (const x of [0.5, 1, 1.5]) store.updateItem(id, { x }, { transient: true });
    store.updateItem(id, { x: 1.5 });
    expect(changes).toEqual(['transient', 'transient', 'transient', 'items']);

    store.undo();
    expect(store.get().items[0].x).toBe(0);
    store.redo();
    expect(store.get().items[0].x).toBe(1.5);
    store.undo();
    store.undo();
    expect(store.get().items).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('cancels a drag that is undone before it is committed', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    store.updateItem(id, { x: 1 }, { transient: true });
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.get().items[0].x).toBe(0);
    expect(store.get().items).toHaveLength(1);
  });

  it('does not record selection, and drops the selection when its item is undone away', () => {
    const store = createStore();
    const a = store.addItem(dome);
    const b = store.addItem(dome);
    const changes = recordChanges(store);
    store.select(a.id);
    store.select(a.id);
    store.select(12345);
    expect(changes).toEqual(['selection', 'selection']);
    expect(store.selectedId()).toBeNull();
    store.select(b.id);
    store.undo();
    expect(store.selectedId()).toBeNull();
    expect(store.get().items.map((i) => i.id)).toEqual([a.id]);
  });

  it('keeps the last 100 steps', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    for (let i = 1; i <= 150; i++) store.updateItem(id, { rot: i });
    let steps = 0;
    while (store.canUndo()) {
      store.undo();
      steps++;
    }
    expect(steps).toBe(100);
    expect(store.get().items[0].rot).toBe(50);
  });
});

describe('other edits', () => {
  it('removes, duplicates and clears items', () => {
    const store = createStore();
    const a = store.addItem(dome);
    const copy = store.duplicateItem(a.id)!;
    expect(copy).toMatchObject({ name: a.name, l: a.l, x: a.x + 0.5, z: a.z + 0.5 });
    expect(copy.id).not.toBe(a.id);
    expect(store.selectedId()).toBe(copy.id);
    expect(store.duplicateItem(999)).toBeNull();

    store.removeItem(copy.id);
    expect(store.selectedId()).toBeNull();
    expect(store.get().items).toEqual([a]);

    const changes = recordChanges(store);
    store.clearItems();
    expect(store.get().items).toEqual([]);
    expect(changes).toEqual(['all']);
    store.undo();
    expect(store.get().items).toEqual([a]);
  });

  it('refuses to duplicate beyond the item limit', () => {
    const store = createStore();
    const { id } = store.addItem({ ...dome, l: 0.2, w: 0.2 });
    for (let i = 1; i < MAX_ITEMS; i++) store.duplicateItem(id);
    expect(store.get().items).toHaveLength(MAX_ITEMS);
    expect(store.duplicateItem(id)).toBeNull();
    expect(store.get().items).toHaveLength(MAX_ITEMS);
  });

  it('saves and reloads a plan at exactly the item limit (the UI stops adding there)', () => {
    const store = createStore({ ...DEFAULT_PLAN, site: { l: 20, w: 20, surface: 'grass' } });
    for (let i = 0; i < MAX_ITEMS; i++) store.addItem({ ...dome, name: `帳 ${i}`, l: 0.5, w: 0.5 });
    const copy = createStore();
    expect(copy.loadShareString(store.toShareString())).toBe(true);
    expect(copy.get().items.map((i) => i.name)).toEqual(store.get().items.map((i) => i.name));
  });

  it('keeps a sheltered pitch of unknown height, and drops a non-boolean roofed', () => {
    const store = createStore();
    store.setSite({ l: 6, w: 4, surface: 'deck', roofed: true });
    expect(store.get().site).toEqual({ l: 6, w: 4, surface: 'deck', roofed: true });
    // roofH implies roofed, whatever roofed says
    store.setSite({ l: 6, w: 4, surface: 'deck', roofH: 2.4, roofed: false });
    expect(store.get().site).toEqual({ l: 6, w: 4, surface: 'deck', roofH: 2.4, roofed: true });
    store.setSite({ l: 6, w: 4, surface: 'deck', roofed: false });
    expect(store.get().site).toEqual({ l: 6, w: 4, surface: 'deck' });
    store.setSite({ l: 6, w: 4, surface: 'deck', roofed: 'yes' as unknown as boolean });
    expect(store.get().site).toEqual({ l: 6, w: 4, surface: 'deck' });
    expect(store.canUndo()).toBe(true);
  });

  it('clamps the pitch and rope margin, as undoable steps', () => {
    const store = createStore();
    const changes = recordChanges(store);
    store.setSite({ l: 100, w: 0.5, surface: 'deck', roofH: 20, campId: 'easycamp-661', zoneId: '6702', label: '夢想家園 · 仁愛區' });
    expect(store.get().site).toEqual({ l: 60, w: 1, surface: 'deck', roofH: 8, roofed: true, campId: 'easycamp-661', zoneId: '6702', label: '夢想家園 · 仁愛區' });
    store.setSite({ l: 6, w: 4, surface: 'grass', roofH: 1 });
    expect(store.get().site).toEqual({ l: 6, w: 4, surface: 'grass', roofH: 1.5, roofed: true });
    store.setRopeMargin(5);
    expect(store.get().ropeMargin).toBe(2);
    store.setRopeMargin(-1);
    expect(store.get().ropeMargin).toBe(0);
    store.setRopeMargin(Number.NaN);
    expect(changes).toEqual(['site', 'site', 'site', 'site']);
    store.undo();
    expect(store.get().ropeMargin).toBe(2);
  });

  it('pulls items back when the pitch shrinks under them', () => {
    const store = createStore({ ...DEFAULT_PLAN, site: { l: 40, w: 40, surface: 'grass' } });
    const { id } = store.addItem(dome);
    store.updateItem(id, { x: 20 });
    const changes = recordChanges(store);
    store.setSite({ l: 8, w: 5, surface: 'grass' });
    expect(store.get().items[0].x).toBe(9);
    expect(changes).toEqual(['all']);
  });
});

describe('transact', () => {
  const pitch = { l: 10, w: 6, surface: 'gravel' as const, campId: 'easycamp-1', zoneId: '2', label: '營區 · A區' };

  function storeWithTwoItems() {
    const store = createStore();
    const a = store.addItem(dome);
    const b = store.addItem(car);
    return { store, a, b };
  }

  it('applies a batch as one notification and one undo step', () => {
    const { store, a, b } = storeWithTwoItems();
    const before = store.get();
    const changes = recordChanges(store);
    store.transact(() => {
      store.setSite(pitch);
      store.updateItem(a.id, { x: -2, rot: 90 });
      store.updateItem(b.id, { x: 2 });
    });
    expect(changes).toEqual(['all']);
    const after = store.get();
    expect(after.site).toEqual(pitch);
    expect(after.items.map((i) => [i.x, i.rot])).toEqual([
      [-2, 90],
      [2, 0],
    ]);

    store.undo();
    expect(store.get()).toBe(before);
    store.redo();
    expect(store.get()).toBe(after);
    store.undo();
    store.undo();
    store.undo();
    expect(store.get().items).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('notifies listeners with the finished plan, not the steps in between', () => {
    const { store, a } = storeWithTwoItems();
    const seen: Plan[] = [];
    store.subscribe((plan) => seen.push(plan));
    store.transact(() => {
      store.updateItem(a.id, { x: 1 });
      store.updateItem(a.id, { x: 2 });
    });
    expect(seen).toEqual([store.get()]);
    expect(seen[0].items[0].x).toBe(2);
  });

  it('changes nothing, records nothing and rethrows when the callback throws', () => {
    const { store, a, b } = storeWithTwoItems();
    store.updateItem(a.id, { x: 1 });
    store.undo(); // leaves a redo step, which must survive too
    store.select(a.id);
    const before = store.get();
    const changes = recordChanges(store);
    const failure = new Error('boom');

    expect(() =>
      store.transact(() => {
        store.setSite(pitch);
        store.removeItem(a.id);
        store.addItem(tarp);
        store.updateItem(b.id, { x: 3 }, { transient: true });
        throw failure;
      }),
    ).toThrow(failure);

    expect(changes).toEqual([]);
    expect(store.get()).toBe(before);
    expect(store.selectedId()).toBe(a.id);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(store.get().items[0].x).toBe(1);
    store.undo();
    store.undo();
    store.undo();
    expect(store.get().items).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('records nothing for a batch that changes nothing', () => {
    const { store, a } = storeWithTwoItems();
    const before = store.get();
    const changes = recordChanges(store);
    store.transact(() => store.updateItem(a.id, { x: a.x }));
    store.transact(() => {});
    expect(changes).toEqual([]);
    expect(store.get()).toBe(before);
    store.undo();
    expect(store.get().items).toHaveLength(1);
  });

  it('joins nested batches to the outer one; an inner failure undoes only the inner part', () => {
    const { store, a, b } = storeWithTwoItems();
    const changes = recordChanges(store);
    store.transact(() => {
      store.updateItem(a.id, { x: 1 });
      store.transact(() => store.updateItem(b.id, { x: 2 }));
      try {
        store.transact(() => {
          store.updateItem(a.id, { x: 3 });
          throw new Error('inner');
        });
      } catch {
        // the outer batch carries on without the inner one
      }
    });
    expect(changes).toEqual(['all']);
    expect(store.get().items.map((i) => i.x)).toEqual([1, 2]);
    store.undo();
    expect(store.get().items.map((i) => i.x)).toEqual([a.x, b.x]);
  });

  it('folds a drag in progress into the batch, as any committed change does', () => {
    const { store, a } = storeWithTwoItems();
    store.updateItem(a.id, { x: 1 }, { transient: true });
    store.updateItem(a.id, { x: 1.5 }, { transient: true });
    store.transact(() => store.setSite(pitch));
    expect(store.get().items[0].x).toBe(1.5);
    store.undo();
    expect(store.get().items[0].x).toBe(a.x);
    expect(store.get().site).toEqual(DEFAULT_PLAN.site);
  });

  it('keeps a drag in progress when the batch changes nothing', () => {
    const { store, a } = storeWithTwoItems();
    store.updateItem(a.id, { x: 1 }, { transient: true });
    store.transact(() => {});
    store.updateItem(a.id, { x: 1 });
    store.undo();
    expect(store.get().items[0].x).toBe(a.x);
  });

  it('keeps the selection made inside the batch and clears the redo history', () => {
    const { store, a } = storeWithTwoItems();
    store.updateItem(a.id, { x: 1 });
    store.undo();
    let added: Item | null = null;
    store.transact(() => {
      added = store.addItem(dome);
    });
    expect(store.selectedId()).toBe(added!.id);
    expect(store.canRedo()).toBe(false);
  });
});

describe('share strings', () => {
  function richStore() {
    const store = createStore();
    store.setSite({ l: 7.5, w: 8, surface: 'gravel', roofH: 2.8, campId: 'easycamp-661', zoneId: '6702', label: '桃園復興 拉拉山 夢想家園露營區 · 仁愛區' });
    store.setRopeMargin(0.7);
    const t = store.addItem({ ...dome, name: 'Snow Peak 雪峰祭 Amenity Dome M', catalogId: 'snowpeak-sde-001' });
    store.updateItem(t.id, { x: -1.25, z: 2.375, rot: 33.5, color: 0x123456 });
    store.addItem(tarp);
    store.addItem({ kind: 'person', shape: '', name: '人（比例參考）', l: 0.5, w: 0.35, h: 1.7, color: 0xc98a62, generic: true });
    return store;
  }

  const withoutIds = (plan: Plan) => ({ ...plan, items: plan.items.map((item) => ({ ...item, id: 0 })) });

  it('round-trips every field and is URL-safe', () => {
    const source = richStore();
    const encoded = source.toShareString();
    expect(encoded).toMatch(/^1\.[A-Za-z0-9_-]+$/);

    const target = createStore();
    target.addItem(car);
    const changes = recordChanges(target);
    expect(target.loadShareString(encoded)).toBe(true);
    expect(withoutIds(target.get())).toEqual(withoutIds(source.get()));
    expect(target.selectedId()).toBeNull();
    expect(changes).toEqual(['all']);
    expect(new Set(target.get().items.map((i) => i.id)).size).toBe(3);

    target.undo();
    expect(target.get().items.map((i) => i.kind)).toEqual(['car']);
  });

  it('loads a fresh plan as the starting point, with no undo history', () => {
    const encoded = richStore().toShareString();
    const store = createStore();
    const a = store.addItem(car);
    store.undo();
    store.addItem(dome);
    store.select(a.id);
    const changes = recordChanges(store);
    expect(store.loadShareString(encoded, { fresh: true })).toBe(true);
    expect(changes).toEqual(['all']);
    expect(store.selectedId()).toBeNull();
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    const loaded = store.get();
    store.undo();
    expect(store.get()).toBe(loaded);
    expect(Object.isFrozen(loaded.items[0])).toBe(true);
    // Later edits are undoable back to the loaded plan, never past it.
    store.removeItem(loaded.items[0].id);
    store.undo();
    expect(store.get()).toBe(loaded);
    expect(store.canUndo()).toBe(false);
  });

  it('leaves the plan and history alone when a fresh load is invalid', () => {
    const store = createStore();
    store.addItem(car);
    const before = store.get();
    expect(store.loadShareString('garbage', { fresh: true })).toBe(false);
    expect(store.get()).toBe(before);
    expect(store.canUndo()).toBe(true);
  });

  describe('sheltered pitch of unknown height', () => {
    const roofedUnknown = { l: 6, w: 4, surface: 'deck' as const, roofed: true, label: '雨棚區' };

    it('round-trips through a share string', () => {
      const source = createStore();
      source.setSite(roofedUnknown);
      const target = createStore();
      expect(target.loadShareString(source.toShareString())).toBe(true);
      expect(target.get().site).toEqual(roofedUnknown);
    });

    it('is written as an optional trailing site element, only when roofH does not already say it', () => {
      const decode = (encoded: string) => JSON.parse(Buffer.from(encoded.slice(2), 'base64url').toString());
      const store = createStore();
      store.setSite(roofedUnknown);
      expect(decode(store.toShareString())[0]).toEqual([6, 4, 'deck', null, null, null, '雨棚區', true]);
      store.setSite({ ...roofedUnknown, roofH: 2.5 });
      expect(decode(store.toShareString())[0]).toEqual([6, 4, 'deck', 2.5, null, null, '雨棚區']);
      store.setSite({ l: 6, w: 4, surface: 'deck' });
      expect(decode(store.toShareString())[0]).toEqual([6, 4, 'deck', null, null, null, null]);
    });

    it('still loads strings saved before the flag existed', () => {
      const store = createStore();
      expect(store.loadShareString(shareString([[6, 4, 'deck', 2.5, null, null, null], 0.5, [tent]]))).toBe(true);
      expect(store.get().site).toEqual({ l: 6, w: 4, surface: 'deck', roofH: 2.5, roofed: true });
      expect(store.loadShareString(shareString([site, 0.5, [tent]]))).toBe(true);
      expect(store.get().site).toEqual({ l: 8, w: 5, surface: 'grass' });
      expect(store.loadShareString(shareString([[...site, false], 0.5, []]))).toBe(true);
      expect(store.get().site).toEqual({ l: 8, w: 5, surface: 'grass' });
    });
  });

  it('rounds to millimetres', () => {
    const store = createStore();
    const { id } = store.addItem(dome);
    store.updateItem(id, { x: 1.23456789 });
    const copy = createStore();
    copy.loadShareString(store.toShareString());
    expect(copy.get().items[0].x).toBe(1.235);
  });

  const site = [8, 5, 'grass', null, null, null, null];
  const tent = ['tent', 'dome', '帳', 2.7, 2.7, 1.7, 0x6f8f72, 0, 0, 0];

  it('accepts a hand-built string and clamps out-of-range values', () => {
    const store = createStore();
    const big = ['tent', 'dome', '帳', 99, 2.7, 1.7, 0, 500, 0, -30, 'cat-1'];
    expect(store.loadShareString(shareString([site, 9, [big]]))).toBe(true);
    expect(store.get().ropeMargin).toBe(2);
    expect(store.get().items[0]).toMatchObject({ l: 30, x: 9, rot: 330, catalogId: 'cat-1' });
  });

  it.each([
    ['empty', ''],
    ['garbage', 'hello world'],
    ['no version', Buffer.from(JSON.stringify([site, 0, []])).toString('base64url')],
    ['wrong version', shareString([site, 0, []], '2')],
    ['bad base64', '1.@@@@'],
    ['bad base64 length', '1.A'],
    ['invalid UTF-8', `1.${Buffer.from([0xff, 0xfe, 0x5b]).toString('base64url')}`],
    ['not JSON', `1.${Buffer.from('[1,2').toString('base64url')}`],
    ['an object', shareString({ site, items: [] })],
    ['missing items', shareString([site, 0])],
    ['infinite number', `1.${Buffer.from(`[[8,5,"grass",null,null,null,null],0,[["tent","dome","x",1e999,1,1,0,0,0,0]]]`).toString('base64url')}`],
    ['null for a number', shareString([site, 0, [['tent', 'dome', 'x', null, 1, 1, 0, 0, 0, 0]]])],
    ['string for a number', shareString([['8', 5, 'grass', null, null, null, null], 0, []])],
    ['non-boolean roofed', shareString([[8, 5, 'grass', null, null, null, null, 1], 0, []])],
    ['extra site field', shareString([[8, 5, 'grass', null, null, null, null, true, 'more'], 0, []])],
    ['unknown kind', shareString([site, 0, [['boat', '', 'x', 1, 1, 1, 0, 0, 0, 0]]])],
    ['shape of another kind', shareString([site, 0, [['tent', 'hexa', 'x', 1, 1, 1, 0, 0, 0, 0]]])],
    ['unknown surface', shareString([[8, 5, 'lava', null, null, null, null], 0, []])],
    ['bad colour', shareString([site, 0, [['tent', 'dome', 'x', 1, 1, 1, -1, 0, 0, 0]]])],
    ['extra field', shareString([site, 0, [[...tent, 'id', 'more']]])],
    ['non-string catalogue id', shareString([site, 0, [[...tent, 42]]])],
    ['overlong name', shareString([site, 0, [['tent', 'dome', 'x'.repeat(500), 1, 1, 1, 0, 0, 0, 0]]])],
    ['61 items', shareString([site, 0, Array.from({ length: 61 }, () => tent)])],
    ['huge input', `1.${'A'.repeat(100_000)}`],
  ])('rejects %s and leaves the plan untouched', (_, encoded) => {
    const store = createStore();
    store.addItem(car);
    const before = store.get();
    const changes = recordChanges(store);
    expect(store.loadShareString(encoded)).toBe(false);
    expect(store.get()).toBe(before);
    expect(changes).toEqual([]);
  });

  it('accepts exactly 60 items', () => {
    expect(createStore().loadShareString(shareString([site, 0, Array.from({ length: 60 }, () => tent)]))).toBe(true);
  });
});
