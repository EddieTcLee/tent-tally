/**
 * Campsite records for the 營位 and 查帳 tabs.
 *
 * Defensive reading of campsites.json records. The file comes from a crawler and is only checked
 * at the top level on load, so one odd record must not take the whole campsite list down: records
 * without what the list needs are skipped, odd zones and sizes are dropped, optional text defaults.
 */
import type { Camp, CampData, Dim, Site, SurfaceType, Zone } from '../api';
import { loadCamps } from '../core/catalog';
import { normalise, SURFACE_LABELS } from './format';

type Loose = Record<string, unknown>;

/** North to south, then the east coast and the islands. */
const CITY_ORDER = [
  '基隆市', '台北市', '新北市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '台中市', '彰化縣', '南投縣', '雲林縣',
  '嘉義市', '嘉義縣', '台南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '台東縣', '澎湖縣', '金門縣', '連江縣',
];

export interface CampList {
  data: CampData;
  /** Usable records, in region order. */
  camps: Camp[];
}

let campList: Promise<CampList> | undefined;

/** The cleaned campsite list shared by the 營位 and 查帳 tabs; loaded and cleaned once. */
export function loadCampList(): Promise<CampList> {
  if (!campList) {
    campList = loadCamps().then((data) => ({ data, camps: sortByCity(usableCamps(data.camps)) }));
    // Forget a failure so a later call can retry.
    campList.catch(() => {
      campList = undefined;
    });
  }
  return campList;
}

export function sortByCity(camps: readonly Camp[]): Camp[] {
  const rank = (camp: Camp) => {
    const i = CITY_ORDER.indexOf(normalise(camp.city));
    return i === -1 ? CITY_ORDER.length : i;
  };
  return [...camps].sort((a, b) => rank(a) - rank(b));
}

/** The pitch was picked from this footprint of this zone (and not resized since). */
export function isPickedDim(site: Site, campId: string, zoneId: string, dim: Dim): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
  return site.campId === campId && site.zoneId === zoneId && near(site.l, dim.l) && near(site.w, dim.w);
}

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
