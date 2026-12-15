/** Value limits shared by the store (user edits) and the share-link decoder (untrusted input). */
import type { Item, ItemKind, ItemPatch, ItemShape, Plan, Site, SurfaceType } from '../api';

export const MAX_ITEMS = 60;
export const MAX_NAME_LENGTH = 80;
export const MAX_ID_LENGTH = 64;
export const MAX_LABEL_LENGTH = 160;

const ITEM_SIZE = [0.2, 30] as const;
const SITE_SIZE = [1, 60] as const;
const ROOF_HEIGHT = [1.5, 8] as const;
export const ROPE_MARGIN = [0, 2] as const;
/** How far past the pitch edge an item may be dragged before it stops. */
const ROAM = 5;

export const ITEM_KINDS: readonly ItemKind[] = ['tent', 'tarp', 'car', 'table', 'chair', 'person'];

/** Valid shapes per kind; the first is the default. */
export const SHAPES: Record<ItemKind, readonly ItemShape[]> = {
  tent: ['dome', 'tunnel', 'tworoom', 'cabin', 'bell', 'tipi'],
  tarp: ['hexa', 'rect'],
  car: ['sedan', 'suv', 'van'],
  table: [''],
  chair: [''],
  person: [''],
};

export const SURFACES: readonly SurfaceType[] = ['grass', 'gravel', 'deck', 'concrete', 'mixed', 'other'];

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isColor(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xffffff;
}

export function clamp(v: number, [lo, hi]: readonly [number, number]): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Degrees in [0, 360). */
export function normaliseRot(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** The valid, clamped subset of `patch` for an item of `kind` on `site`; everything else is dropped. */
export function sanitizePatch(patch: ItemPatch, kind: ItemKind, site: Pick<Site, 'l' | 'w'>): ItemPatch {
  const out: ItemPatch = {};
  for (const key of ['l', 'w', 'h'] as const) {
    const v = patch[key];
    if (isFiniteNumber(v)) out[key] = clamp(v, ITEM_SIZE);
  }
  if (isFiniteNumber(patch.x)) out.x = clamp(patch.x, [-site.l / 2 - ROAM, site.l / 2 + ROAM]);
  if (isFiniteNumber(patch.z)) out.z = clamp(patch.z, [-site.w / 2 - ROAM, site.w / 2 + ROAM]);
  if (isFiniteNumber(patch.rot)) out.rot = normaliseRot(patch.rot);
  if (typeof patch.name === 'string') out.name = patch.name.slice(0, MAX_NAME_LENGTH);
  if (isColor(patch.color)) out.color = patch.color;
  if (patch.shape !== undefined && SHAPES[kind].includes(patch.shape)) out.shape = patch.shape;
  if ('catalogId' in patch && (patch.catalogId === undefined || typeof patch.catalogId === 'string')) {
    out.catalogId = patch.catalogId?.slice(0, MAX_ID_LENGTH);
  }
  return out;
}

/** `item` with a sanitised patch applied; an undefined `catalogId` removes the key. */
export function applyPatch<T extends Omit<Item, 'id'>>(item: T, clean: ItemPatch): T {
  const next: T = { ...item, ...clean };
  if (next.catalogId === undefined) delete next.catalogId;
  return next;
}

const within = (v: number, [lo, hi]: readonly [number, number]) => v >= lo && v <= hi;

/**
 * The site model can hold this pitch size (and clear height, if given) as it is: sanitizeSite would
 * keep the numbers unchanged rather than clamp them. False for anything non-finite.
 */
export function siteHolds(l: number, w: number, roofH?: number): boolean {
  return within(l, SITE_SIZE) && within(w, SITE_SIZE) && (roofH === undefined || within(roofH, ROOF_HEIGHT));
}

/**
 * A clean copy of `site`; unusable sizes fall back to `fallback`. A non-finite roofH means no known
 * height. `roofed` is kept as `true` when the pitch is sheltered — stated as `roofed: true` or implied
 * by a roofH — and left out otherwise, so `site.roofed === true` is the one test for "under a shelter".
 */
export function sanitizeSite(site: Site, fallback: Site): Site {
  const out: Site = {
    l: isFiniteNumber(site.l) ? clamp(site.l, SITE_SIZE) : fallback.l,
    w: isFiniteNumber(site.w) ? clamp(site.w, SITE_SIZE) : fallback.w,
    surface: SURFACES.includes(site.surface) ? site.surface : fallback.surface,
  };
  if (isFiniteNumber(site.roofH)) out.roofH = clamp(site.roofH, ROOF_HEIGHT);
  if (out.roofH !== undefined || site.roofed === true) out.roofed = true;
  if (typeof site.campId === 'string') out.campId = site.campId.slice(0, MAX_ID_LENGTH);
  if (typeof site.zoneId === 'string') out.zoneId = site.zoneId.slice(0, MAX_ID_LENGTH);
  if (typeof site.label === 'string') out.label = site.label.slice(0, MAX_LABEL_LENGTH);
  return out;
}

/**
 * Freezes a plan with its site, items array and every item, so nothing handed out by the store (or
 * kept in its history) can be changed in place. Returns the same object (freezing is idempotent).
 */
export function deepFreezePlan<T extends Plan>(plan: T): T {
  Object.freeze(plan.site);
  for (const item of plan.items) Object.freeze(item);
  Object.freeze(plan.items);
  return Object.freeze(plan);
}

/** Same own enumerable keys with identical values. */
export function shallowEqual<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}
