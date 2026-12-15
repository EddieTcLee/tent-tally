/**
 * Contract between the three parts of the app. Types and interfaces only — no implementation here.
 *
 *   src/core/   plan state, 2D fit checking, catalogues, share links   (no three.js, no DOM building)
 *   src/scene/  three.js stage: renders a Plan, lets the user drag items
 *   src/ui/     DOM panels: campsite search, gear list, toolbar
 *
 * Conventions
 *   - All lengths are metres, angles are degrees.
 *   - World axes: X and Z span the ground, Y is up. The pitch is centred on the origin.
 *   - An item's own length `l` runs along its local X axis, width `w` along local Z.
 *   - `rot` turns an item about Y, counter-clockwise when seen from above.
 */
import type { Camp, CampData, Dim, SurfaceType, Zone } from './shared/types';

export type { Camp, CampData, Dim, SurfaceType, Zone, ZoneKind } from './shared/types';

// ---------------------------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------------------------

export type ItemKind = 'tent' | 'tarp' | 'car' | 'table' | 'chair' | 'person';

export type TentShape = 'dome' | 'tunnel' | 'tworoom' | 'cabin' | 'bell' | 'tipi';
export type TarpShape = 'hexa' | 'rect';
export type CarShape = 'sedan' | 'suv' | 'van';
/** table / chair / person have a single look and use ''. */
export type ItemShape = TentShape | TarpShape | CarShape | '';

export interface Item {
  /** Unique within a plan; never reused. */
  id: number;
  kind: ItemKind;
  shape: ItemShape;
  name: string;
  /** Overall set-up size. For tents this is the manufacturer's footprint without guy lines. */
  l: number;
  w: number;
  h: number;
  /** 0xRRGGBB */
  color: number;
  /** Centre of the item on the ground. */
  x: number;
  z: number;
  rot: number;
  /** Set when the item came from the brand catalogue. */
  catalogId?: string;
}

/** The pitch being planned. `l` spans world X, `w` spans world Z. */
export interface Site {
  l: number;
  w: number;
  surface: SurfaceType;
  /** Clear height under a rain shelter; absent for open-air pitches and when `roofed` but unpublished. */
  roofH?: number;
  /**
   * The pitch is under a rain shelter. With `roofH` unset this means "sheltered, height not published":
   * nothing can be checked against it, so tall items get a 'roof-unknown' warning instead.
   * `roofH` set implies roofed, whatever this says.
   */
  roofed?: boolean;
  /** Set when the size came from the campsite database. */
  campId?: string;
  zoneId?: string;
  /** Human-readable origin, e.g. "卡普休閒農莊 · A區草地". */
  label?: string;
}

export interface Plan {
  site: Site;
  items: Item[];
  /** Extra clearance reserved around every tent for guy lines and pegs (0 = ignore). */
  ropeMargin: number;
}

// ---------------------------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------------------------

/** Something that can be added to the plan. */
export interface ItemPreset {
  kind: ItemKind;
  shape: ItemShape;
  name: string;
  l: number;
  w: number;
  h: number;
  color: number;
  /** true = typical size for the type (user is expected to adjust); false = a specific product. */
  generic: boolean;
  catalogId?: string;
  brand?: string;
  /** Persons, as published, e.g. "4-5". */
  capacity?: string;
  /** Page the dimensions were taken from. */
  sourceUrl?: string;
}

/** One row of public/data/tents.json (centimetres, as manufacturers publish them). */
export interface CatalogEntry {
  id: string;
  kind: 'tent' | 'tarp';
  brand: string;
  model: string;
  nameZh?: string | null;
  sku?: string | null;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  innerCm?: { length: number; width: number } | null;
  /** dome | dome-vestibule | two-room | tunnel | bell | tipi | cabin | popup | inflatable | hexa-tarp | rect-tarp | other */
  shape: string;
  capacity?: string | null;
  sourceUrl: string;
  sourceType: 'manufacturer' | 'distributor' | 'retailer';
}

export interface TentCatalogFile {
  updatedAt: string;
  items: CatalogEntry[];
}

/** Implemented by src/core/catalog.ts */
export interface CatalogApi {
  /** Built-in typical presets for a kind (always available, no network). */
  genericPresets(kind: ItemKind): ItemPreset[];
  /** Brand products from public/data/tents.json; resolves to [] if the file is missing. */
  loadBrandPresets(): Promise<ItemPreset[]>;
  /** Campsite database from public/data/campsites.json. */
  loadCamps(): Promise<CampData>;
}

// ---------------------------------------------------------------------------------------------
// Fit check
// ---------------------------------------------------------------------------------------------

export type Status = 'ok' | 'warn' | 'error';

export type IssueCode =
  | 'outside' // body crosses the pitch boundary            (error)
  | 'rope-outside' // body fits but the guy-line margin doesn't  (warn)
  | 'overlap' // two ground items intersect                  (error)
  | 'too-tall' // taller than the rain shelter's clear height (error)
  | 'roof-unknown'; // under a shelter whose height isn't published (warn; tents, tarps, cars)

export interface Issue {
  itemId: number;
  /** The other item for 'overlap'. */
  otherId?: number;
  level: 'warn' | 'error';
  code: IssueCode;
  /** Ready-to-show zh-TW sentence, e.g. "「圓頂帳」超出營位 35 cm". */
  message: string;
}

export interface CheckResult {
  /** Worst level across all issues. */
  status: Status;
  issues: Issue[];
  /** Worst level per item id; items without issues are 'ok'. */
  byItem: Map<number, Status>;
}

/** A point on the ground: [x, z]. */
export type Pt = [number, number];

/** Implemented by src/core/check.ts and src/core/geometry2d.ts */
export interface CheckApi {
  checkPlan(plan: Plan): CheckResult;
  /** Convex outline of an item on the ground in world coordinates, grown outward by `margin`. */
  worldFootprint(item: Item, margin?: number): Pt[];
}

// ---------------------------------------------------------------------------------------------
// Auto-arrange and reverse lookup ("查帳": which pitches fit my gear?)
// ---------------------------------------------------------------------------------------------

export interface Placement {
  /** Item id in the plan the arrangement was computed for. */
  id: number;
  x: number;
  z: number;
  rot: number;
}

/**
 * 'full'  every item is inside the pitch, nothing overlaps, and every tent's guy-line margin is inside too
 * 'body'  as above, except at least one tent's guy-line margin crosses the pitch boundary
 * Like checkPlan, neither level looks at guy lines crossing each other between tents.
 */
export type FitLevel = 'full' | 'body';

/**
 * A concrete way to place every item of a plan on a pitch. An arrangement is only ever returned when
 * checkPlan() on the resulting plan reports no errors — "it fits" is never a guess.
 * `placements` follow the order of the items they were computed for. Treat arrangements as read-only:
 * matches for pitches of the same size share one object.
 */
export interface Arrangement {
  placements: Placement[];
  fit: FitLevel;
}

/** One published footprint of one campsite zone that the user's gear fits on. */
export interface ZoneMatch {
  camp: Camp;
  zone: Zone;
  dim: Dim;
  /** The pitch to plan on if the user picks this match (same as picking the size in the 營位 tab). */
  site: Site;
  arrangement: Arrangement;
  /** Zone is under a rain shelter whose clear height isn't published: fit is unconfirmed for height. */
  roofUnknown: boolean;
}

/** Implemented by src/core/arrange.ts and src/core/lookup.ts */
export interface LookupApi {
  /**
   * Looks for a placement of all `items` on `site`. Prefers a 'full' arrangement, falls back to 'body'.
   * Returns null when the search finds none — which means "no arrangement found", not proof that none exists.
   */
  findArrangement(items: readonly Item[], site: Site, ropeMargin: number): Arrangement | null;
  /**
   * The Site that picking `dim` of `zone` produces. Only faithful for footprints the site model can
   * hold as published (see isPlannableDim in src/core/lookup.ts); others come out clamped, so neither
   * the lookup nor the 營位 tab offers them.
   */
  siteFromZone(camp: Camp, zone: Zone, dim: Dim): Site;
  /**
   * Every pitch footprint in the database that the items fit on, in database order. Skips footprints
   * whose size or clear height the site model can't hold exactly, and labelled areas that are not a
   * place to pitch (a cooking area, parking …).
   */
  findFittingZones(camps: readonly Camp[], items: readonly Item[], ropeMargin: number): ZoneMatch[];
}

// ---------------------------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------------------------

/**
 * What changed, so listeners can do the minimum:
 *   'site'       pitch size / surface / roof changed
 *   'items'      items added, removed or edited (committed; pushed to undo history)
 *   'transient'  an item is being dragged; not in history, don't rebuild heavy UI
 *   'selection'  only the selected item changed
 *   'all'        everything replaced (load, undo/redo, clear)
 */
export type ChangeKind = 'site' | 'items' | 'transient' | 'selection' | 'all';

export type ItemPatch = Partial<Omit<Item, 'id' | 'kind'>>;

/** Implemented by src/core/store.ts as `createStore(): Store`. */
export interface Store {
  /** Current plan. Treat as read-only; every change goes through the methods below. */
  get(): Plan;
  selectedId(): number | null;
  subscribe(listener: (plan: Plan, change: ChangeKind) => void): () => void;

  setSite(site: Site): void;
  setRopeMargin(metres: number): void;

  /** Adds an item at a free spot near the centre of the pitch and selects it. */
  addItem(preset: ItemPreset): Item;
  /**
   * `transient: true` is for continuous gestures (dragging): listeners get 'transient' and nothing is
   * recorded. Finish the gesture with a normal call so one undo step restores the pre-drag position.
   */
  updateItem(id: number, patch: ItemPatch, opts?: { transient?: boolean }): void;
  removeItem(id: number): void;
  duplicateItem(id: number): Item | null;
  select(id: number | null): void;
  /** Removes all items; keeps the pitch. */
  clearItems(): void;

  /**
   * Runs several changes as one: listeners are notified once after `fn` returns ('all' if the plan
   * changed, 'selection' if only the selection did, nothing if nothing did) and the whole batch is a
   * single undo step. Used when applying a looked-up pitch together with an arrangement.
   * If `fn` throws, nothing is changed.
   */
  transact(fn: () => void): void;

  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;

  /** Compact URL-safe encoding of the whole plan, for share links (goes in location.hash). */
  toShareString(): string;
  /**
   * Replaces the plan from a share string. Returns false (and changes nothing) if it is invalid.
   * `fresh: true` is for start-up loads: the loaded plan becomes the starting point and the undo
   * history is emptied, so Ctrl+Z can't wipe a plan the user just opened.
   */
  loadShareString(encoded: string, opts?: { fresh?: boolean }): boolean;
}

// ---------------------------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------------------------

export type ViewPreset = 'top' | 'iso';

/**
 * Implemented by src/scene/stage.ts as `createStage(container: HTMLElement, store: Store): Stage`.
 * The stage subscribes to the store itself: it draws the pitch and items, colours footprints from
 * checkPlan(), and turns pointer gestures into store.select / store.updateItem calls.
 */
export interface Stage {
  setView(view: ViewPreset): void;
  /** Call when the container's size changes (the stage also observes it on its own). */
  resize(): void;
  /** PNG of the current view. */
  toImage(): Promise<Blob>;
  dispose(): void;
}
