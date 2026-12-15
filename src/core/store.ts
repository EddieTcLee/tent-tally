/**
 * The single source of truth for the plan, with undo/redo and share strings.
 *
 * Plans are never mutated: every change builds a new Plan (unchanged items keep their identity), so
 * listeners can compare objects and history can hold plain references. Every plan the store holds is
 * deep-frozen (site, items array, items), so one handed out by get() can't be changed by accident.
 *
 * Notifications: 'items' and 'all' may also change the selection (add, duplicate, remove, undo);
 * 'site' also covers the rope margin. Inside transact() nothing is sent until the batch ends as one 'all'.
 */
import type { ChangeKind, Item, ItemPatch, ItemPreset, Plan, Pt, Site, Store } from '../api';
import { FIT_TOLERANCE, occupiesGround } from './check';
import { overhang, polygonsOverlap, worldFootprint } from './geometry2d';
import {
  MAX_ITEMS,
  ROPE_MARGIN,
  SHAPES,
  applyPatch,
  clamp,
  deepFreezePlan,
  isFiniteNumber,
  sanitizePatch,
  sanitizeSite,
  shallowEqual,
} from './sanitize';
import { decodePlan, encodePlan } from './share';

export { MAX_ITEMS } from './sanitize';

export const DEFAULT_PLAN: Plan = deepFreezePlan({
  site: { l: 8, w: 5, surface: 'grass' },
  items: [],
  ropeMargin: 0.5,
});

const HISTORY_LIMIT = 100;
const PLACEMENT_STEP = 0.5;
const DUPLICATE_OFFSET = 0.5;

type Listener = (plan: Plan, change: ChangeKind) => void;

/** Everything transact() puts back when its callback throws. */
interface Snapshot {
  plan: Plan;
  selected: number | null;
  past: Plan[];
  future: Plan[];
  gestureBase: Plan | null;
}

/** `initial` is frozen in place and used as is. */
export function createStore(initial: Plan = DEFAULT_PLAN): Store {
  let plan = deepFreezePlan(initial);
  let selected: number | null = null;
  let nextId = maxId(plan) + 1;
  let past: Plan[] = [];
  let future: Plan[] = [];
  /** The plan as it was before the transient gesture in progress, if any. */
  let gestureBase: Plan | null = null;
  /** How many transact() calls are running; listeners hear nothing until the outermost one ends. */
  let transactDepth = 0;
  const listeners = new Set<Listener>();

  const emit = (change: ChangeKind) => {
    if (transactDepth > 0) return;
    for (const listener of [...listeners]) listener(plan, change);
  };
  const find = (id: number) => plan.items.find((item) => item.id === id);

  /** Records the pre-change plan (or pre-gesture plan) as one undo step and applies `next`. */
  function commit(next: Plan, change: ChangeKind) {
    pushPast(gestureBase ?? plan);
    future = [];
    gestureBase = null;
    plan = deepFreezePlan(next);
    emit(change);
  }

  function pushPast(snapshot: Plan) {
    past = [...past, snapshot].slice(-HISTORY_LIMIT);
  }

  /** Jumps to a snapshot from history (or the pre-gesture plan) without recording anything. */
  function restore(next: Plan) {
    gestureBase = null;
    plan = next;
    nextId = Math.max(nextId, maxId(next) + 1);
    if (selected !== null && !find(selected)) selected = null;
    emit('all');
  }

  function withItems(items: Item[]): Plan {
    return { ...plan, items };
  }

  function insert(item: Item): Item {
    selected = item.id;
    commit(withItems([...plan.items, item]), 'items');
    return item;
  }

  /**
   * Ends the outermost transaction: whatever the steps inside recorded, history becomes what it was
   * plus one step back to `before` (to before the drag, if one was in progress), as commit() does.
   */
  function settle(before: Snapshot) {
    past = before.past;
    future = before.future;
    if (plan === before.plan) {
      gestureBase = before.gestureBase;
      if (selected !== before.selected) emit('selection');
      return;
    }
    pushPast(before.gestureBase ?? before.plan);
    future = [];
    gestureBase = null;
    emit('all');
  }

  return {
    get: () => plan,
    selectedId: () => selected,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setSite(site: Site) {
      const clean = sanitizeSite(site, plan.site);
      if (shallowEqual(clean, plan.site)) return;
      // Pull back any item the smaller pitch would leave beyond the drag limit.
      const items = plan.items.map((item) => {
        const next = applyPatch(item, sanitizePatch({ x: item.x, z: item.z }, item.kind, clean));
        return shallowEqual(next, item) ? item : next;
      });
      const moved = items.some((item, i) => item !== plan.items[i]);
      commit({ ...plan, site: clean, items: moved ? items : plan.items }, moved ? 'all' : 'site');
    },

    setRopeMargin(metres: number) {
      if (!isFiniteNumber(metres)) return;
      const ropeMargin = clamp(metres, ROPE_MARGIN);
      if (ropeMargin !== plan.ropeMargin) commit({ ...plan, ropeMargin }, 'site');
    },

    addItem(preset: ItemPreset) {
      const blank: Item = {
        id: nextId++,
        kind: preset.kind,
        shape: SHAPES[preset.kind][0],
        name: '',
        l: 1,
        w: 1,
        h: 1,
        color: 0x888888,
        x: 0,
        z: 0,
        rot: 0,
      };
      const { shape, name, l, w, h, color, catalogId } = preset;
      const item = applyPatch(blank, sanitizePatch({ shape, name, l, w, h, color, catalogId }, preset.kind, plan.site));
      const [x, z] = findFreeSpot(item, plan);
      return insert({ ...item, x, z });
    },

    updateItem(id: number, patch: ItemPatch, opts?: { transient?: boolean }) {
      const item = find(id);
      if (!item) return;
      const next = applyPatch(item, sanitizePatch(patch, item.kind, plan.site));
      const unchanged = shallowEqual(next, item);
      const items = plan.items.map((it) => (it.id === id ? next : it));
      if (opts?.transient) {
        if (unchanged) return;
        gestureBase ??= plan;
        plan = deepFreezePlan(withItems(items));
        emit('transient');
      } else if (!unchanged || gestureBase) {
        commit(withItems(items), 'items');
      }
    },

    removeItem(id: number) {
      if (!find(id)) return;
      if (selected === id) selected = null;
      commit(withItems(plan.items.filter((item) => item.id !== id)), 'items');
    },

    duplicateItem(id: number) {
      const source = find(id);
      if (!source || plan.items.length >= MAX_ITEMS) return null;
      const offset = { x: source.x + DUPLICATE_OFFSET, z: source.z + DUPLICATE_OFFSET };
      return insert(applyPatch({ ...source, id: nextId++ }, sanitizePatch(offset, source.kind, plan.site)));
    },

    select(id: number | null) {
      const next = id !== null && find(id) ? id : null;
      if (next === selected) return;
      selected = next;
      emit('selection');
    },

    clearItems() {
      if (plan.items.length === 0) return;
      selected = null;
      commit(withItems([]), 'all');
    },

    transact(fn: () => void) {
      // nextId is deliberately not rolled back: ids are never reused.
      const before: Snapshot = { plan, selected, past, future, gestureBase };
      transactDepth++;
      try {
        fn();
      } catch (error) {
        ({ plan, selected, past, future, gestureBase } = before);
        throw error;
      } finally {
        transactDepth--;
      }
      if (transactDepth === 0) settle(before);
    },

    undo() {
      if (gestureBase) return restore(gestureBase);
      const previous = past.at(-1);
      if (!previous) return;
      past = past.slice(0, -1);
      future = [...future, plan];
      restore(previous);
    },

    redo() {
      const next = future.at(-1);
      if (!next) return;
      future = future.slice(0, -1);
      pushPast(gestureBase ?? plan);
      restore(next);
    },

    canUndo: () => past.length > 0 || gestureBase !== null,
    canRedo: () => future.length > 0,

    toShareString: () => encodePlan(plan),

    loadShareString(encoded: string, opts?: { fresh?: boolean }) {
      const decoded = decodePlan(encoded);
      if (!decoded) return false;
      selected = null;
      const next: Plan = { ...decoded, items: decoded.items.map((item) => ({ ...item, id: nextId++ })) };
      if (opts?.fresh) {
        // A start-up load is the starting point, not an edit: nothing to undo back to.
        past = [];
        future = [];
        gestureBase = null;
        plan = deepFreezePlan(next);
        emit('all');
      } else {
        commit(next, 'all');
      }
      return true;
    },
  };
}

function maxId(plan: Plan): number {
  return plan.items.reduce((max, item) => Math.max(max, item.id), 0);
}

/**
 * Centre of the pitch if the item fits there, else the nearest point of a PLACEMENT_STEP grid
 * (searched ring by ring outward) where it is inside the pitch and clear of every ground item.
 * Tarps only need to be inside. Falls back to the centre when nothing fits.
 */
function findFreeSpot(item: Item, plan: Plan): Pt {
  const obstacles = occupiesGround(item.kind)
    ? plan.items.filter((other) => occupiesGround(other.kind)).map((other) => worldFootprint(other))
    : [];
  for (const [x, z] of gridOutward(plan.site)) {
    const body = worldFootprint({ ...item, x, z });
    if (overhang(body, plan.site) <= FIT_TOLERANCE && !obstacles.some((o) => polygonsOverlap(body, o))) {
      return [x, z];
    }
  }
  return [0, 0];
}

/** Grid points on the pitch, nearest to the centre first; ties go counter-clockwise from +X. */
function gridOutward(site: Pick<Site, 'l' | 'w'>): Pt[] {
  const nx = Math.floor(site.l / 2 / PLACEMENT_STEP);
  const nz = Math.floor(site.w / 2 / PLACEMENT_STEP);
  const points: Pt[] = [];
  for (let i = -nx; i <= nx; i++) {
    for (let j = -nz; j <= nz; j++) points.push([i * PLACEMENT_STEP, j * PLACEMENT_STEP]);
  }
  const angle = ([x, z]: Pt) => (Math.atan2(-z, x) + 2 * Math.PI) % (2 * Math.PI);
  return points.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || angle(a) - angle(b));
}
