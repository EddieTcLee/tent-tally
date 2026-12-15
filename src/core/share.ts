/**
 * Share-link codec: `1.` + base64url(UTF-8 JSON of a compact array form).
 *
 *   [site, ropeMargin, items]
 *   site = [l, w, surface, roofH | null, campId | null, zoneId | null, label | null, roofed?]
 *   item = [kind, shape, name, l, w, h, color, x, z, rot, catalogId?]
 *
 * `roofed` (boolean) was added later as an optional trailing element, so strings written before it
 * still load. It is only written when it says something roofH doesn't: sheltered, height unknown.
 *
 * Lengths are rounded to the millimetre and angles to 0.01°. Item ids are not stored; the store
 * assigns fresh ones on load. Decoding treats the string as hostile: anything unexpected is rejected.
 */
import type { Item, ItemKind, ItemShape, Plan, Site, SurfaceType } from '../api';
import {
  ITEM_KINDS,
  MAX_ID_LENGTH,
  MAX_ITEMS,
  MAX_LABEL_LENGTH,
  MAX_NAME_LENGTH,
  ROPE_MARGIN,
  SHAPES,
  SURFACES,
  applyPatch,
  clamp,
  isColor,
  isFiniteNumber,
  sanitizePatch,
  sanitizeSite,
} from './sanitize';

const VERSION_PREFIX = '1.';
/** Generous upper bound for MAX_ITEMS items with long names; anything longer is not ours. */
const MAX_ENCODED_LENGTH = 64_000;

type SiteTuple = [number, number, SurfaceType, number | null, string | null, string | null, string | null, boolean?];
type ItemTuple = [ItemKind, ItemShape, string, number, number, number, number, number, number, number, string?];

export type DecodedPlan = { site: Site; ropeMargin: number; items: Omit<Item, 'id'>[] };

export function encodePlan(plan: Plan): string {
  const { site } = plan;
  const siteTuple: SiteTuple = [
    mm(site.l),
    mm(site.w),
    site.surface,
    site.roofH === undefined ? null : mm(site.roofH),
    site.campId ?? null,
    site.zoneId ?? null,
    site.label ?? null,
  ];
  if (site.roofed === true && site.roofH === undefined) siteTuple.push(true);
  const items = plan.items.map((it): ItemTuple => {
    const tuple: ItemTuple = [
      it.kind, it.shape, it.name, mm(it.l), mm(it.w), mm(it.h), it.color, mm(it.x), mm(it.z), round(it.rot, 100),
    ];
    if (it.catalogId !== undefined) tuple.push(it.catalogId);
    return tuple;
  });
  const json = JSON.stringify([siteTuple, mm(plan.ropeMargin), items]);
  return VERSION_PREFIX + toBase64Url(new TextEncoder().encode(json));
}

/** The plan in `encoded`, or null if it is not a valid share string of this version. */
export function decodePlan(encoded: string): DecodedPlan | null {
  if (typeof encoded !== 'string' || encoded.length > MAX_ENCODED_LENGTH) return null;
  if (!encoded.startsWith(VERSION_PREFIX)) return null;
  const data = parseJson(encoded.slice(VERSION_PREFIX.length));
  if (!Array.isArray(data) || data.length !== 3) return null;
  const [siteData, ropeMargin, itemsData] = data as unknown[];
  const site = readSite(siteData);
  if (!site || !isFiniteNumber(ropeMargin) || !Array.isArray(itemsData) || itemsData.length > MAX_ITEMS) {
    return null;
  }
  const items: Omit<Item, 'id'>[] = [];
  for (const raw of itemsData) {
    const item = readItem(raw, site);
    if (!item) return null;
    items.push(item);
  }
  return { site, ropeMargin: clamp(ropeMargin, ROPE_MARGIN), items };
}

function readSite(raw: unknown): Site | null {
  if (!Array.isArray(raw) || raw.length < 7 || raw.length > 8) return null;
  const [l, w, surface, roofH, campId, zoneId, label, roofed] = raw as unknown[];
  if (raw.length === 8 && typeof roofed !== 'boolean') return null;
  if (!isFiniteNumber(l) || !isFiniteNumber(w) || !SURFACES.includes(surface as SurfaceType)) return null;
  if (roofH !== null && !isFiniteNumber(roofH)) return null;
  if (!isOptionalString(campId, MAX_ID_LENGTH) || !isOptionalString(zoneId, MAX_ID_LENGTH)) return null;
  if (!isOptionalString(label, MAX_LABEL_LENGTH)) return null;
  const site: Site = { l, w, surface: surface as SurfaceType };
  if (roofH !== null) site.roofH = roofH;
  if (roofed === true) site.roofed = true;
  if (campId !== null) site.campId = campId;
  if (zoneId !== null) site.zoneId = zoneId;
  if (label !== null) site.label = label;
  return sanitizeSite(site, site);
}

function readItem(raw: unknown, site: Site): Omit<Item, 'id'> | null {
  if (!Array.isArray(raw) || raw.length < 10 || raw.length > 11) return null;
  const [kind, shape, name, l, w, h, color, x, z, rot, catalogId] = raw as unknown[];
  if (!ITEM_KINDS.includes(kind as ItemKind)) return null;
  const itemKind = kind as ItemKind;
  if (!SHAPES[itemKind].includes(shape as ItemShape)) return null;
  if (typeof name !== 'string' || name.length > MAX_NAME_LENGTH || !isColor(color)) return null;
  if (![l, w, h, x, z, rot].every(isFiniteNumber)) return null;
  if (raw.length === 11 && !(typeof catalogId === 'string' && catalogId.length <= MAX_ID_LENGTH)) return null;

  const fields = { shape, name, l, w, h, color, x, z, rot, catalogId } as Omit<Item, 'id' | 'kind'>;
  return applyPatch({ kind: itemKind, ...fields }, sanitizePatch(fields, itemKind, site));
}

function isOptionalString(v: unknown, maxLength: number): v is string | null {
  return v === null || (typeof v === 'string' && v.length <= maxLength);
}

/** JSON value encoded as base64url UTF-8, or undefined if any layer is malformed. */
function parseJson(body: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return undefined;
  try {
    const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function mm(v: number): number {
  return round(v, 1000);
}

function round(v: number, per: number): number {
  return Math.round(v * per) / per;
}
