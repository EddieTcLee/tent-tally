/**
 * Defensive reading of campsites.json records. The file comes from a crawler and is only checked
 * at the top level on load, so one odd record must not take the whole campsite list down: records
 * without what the list needs are skipped, odd zones and sizes are dropped, optional text defaults.
 */
import type { Camp, Dim, SurfaceType, Zone } from '../api';
import { SURFACE_LABELS } from './format';

type Loose = Record<string, unknown>;

const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const size = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

export function usableCamps(raw: readonly unknown[]): Camp[] {
  const camps: Camp[] = [];
  for (const r of raw) {
    const camp = usableCamp(r);
    if (camp) camps.push(camp);
  }
  return camps;
}

function usableCamp(r: unknown): Camp | null {
  if (!isObject(r) || typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null;
  if (!Array.isArray(r.zones)) return null;
  return {
    ...(r as unknown as Camp),
    name: r.name,
    city: text(r.city),
    district: text(r.district),
    altitude: typeof r.altitude === 'string' && r.altitude ? r.altitude : undefined,
    url: text(r.url),
    hasLayoutMap: r.hasLayoutMap === true,
    features: Array.isArray(r.features) ? r.features.filter((f): f is string => typeof f === 'string') : [],
    zones: r.zones.map(usableZone).filter((z): z is Zone => z !== null),
  };
}

function usableZone(r: unknown): Zone | null {
  if (!isObject(r) || typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  const surfaceType = text(r.surfaceType);
  return {
    id: r.id,
    name: r.name,
    surface: text(r.surface),
    surfaceType: Object.hasOwn(SURFACE_LABELS, surfaceType) ? (surfaceType as SurfaceType) : 'other',
    roofed: r.roofed === true,
    kind: r.kind === 'furnished' ? 'furnished' : 'pitch',
    sizeRaw: text(r.sizeRaw),
    dims: Array.isArray(r.dims) ? r.dims.map(usableDim).filter((d): d is Dim => d !== null) : [],
    count: typeof r.count === 'number' && Number.isFinite(r.count) ? r.count : null,
    unit: typeof r.unit === 'string' ? r.unit : null,
  };
}

function usableDim(r: unknown): Dim | null {
  if (!isObject(r) || !size(r.l) || !size(r.w)) return null;
  const dim: Dim = { l: r.l, w: r.w };
  if (size(r.h)) dim.h = r.h;
  if (typeof r.label === 'string' && r.label) dim.label = r.label;
  if (r.whole === true) dim.whole = true;
  return dim;
}
