/** Zone classification for the crawler: surface, furnished vs bring-your-own-tent, and footprints. */
import type { Dim, SurfaceType, ZoneKind } from '../src/shared/types';
import { parseSize } from './parseSize';

export function classifySurface(surface: string, zoneName: string): { surfaceType: SurfaceType; roofed: boolean } {
  const s = surface + ' ' + zoneName;
  const roofed = /雨棚|雨遮|棚架|室內|遮雨/.test(s);
  const hits = [
    /草/.test(surface) && 'grass',
    /碎石|礫石|石子/.test(surface) && 'gravel',
    /棧板|木板|木平台|平台|木棧/.test(surface) && 'deck',
    /水泥|透水磚|柏油|磁磚|地磚/.test(surface) && 'concrete',
  ].filter(Boolean) as SurfaceType[];
  const surfaceType: SurfaceType = hits.length === 0 ? 'other' : hits.length === 1 ? hits[0] : 'mixed';
  return { surfaceType, roofed };
}

/** Wording that always means the tent, cabin or vehicle is provided, wherever it appears. */
const FURNISHED_RE =
  /固定式帳篷|狩獵帳|遊獵帳|神殿帳|免搭|豪華野營|露營屋|輕露營|懶人|附帳篷|露營車|車屋|球型帳|星球帳|咘咘車|宮廷帳|免裝備|蒙古包|太空艙|水管屋|涵管|空中帳/;
/**
 * Buildings that are often only a landmark in a pitch's name ("木屋前景觀區", "雨棚區(木屋教室)").
 * They mean "furnished" only when the surface column doesn't describe ground you pitch on.
 */
const BUILDING_RE = /木屋|小屋|房|套房|民宿|貨櫃/;
/** A surface you pitch a tent on. */
const GROUND_RE = /草|碎石|礫石|石子|棧板|木板|木平台|平台|木棧|水泥|透水磚|柏油|磁磚|地磚|泥土|沙地|雨棚|雨遮|棚架/;

export function classifyKind(zoneName: string, surface: string, sizeRaw: string, unit: string | null): ZoneKind {
  const s = `${zoneName} ${surface} ${sizeRaw}`;
  if (unit === '間' || unit === '棟' || unit === '房') return 'furnished';
  if (FURNISHED_RE.test(s)) return 'furnished';
  if (BUILDING_RE.test(s) && !GROUND_RE.test(surface)) return 'furnished';
  return 'pitch';
}

/** Size wording that explicitly gives the whole area: "長12M*寬3M /區". */
const PER_ZONE_RE = /\/\s*區/;

/**
 * Footprints of a zone. A size quoted "per 區" is the whole area shared by its pitches. A zone merely
 * *counted* in 區 is not enough to say so: many group areas ("10帳包區 5M*8M") still quote one tent's share.
 */
export function zoneDims(sizeRaw: string): Dim[] {
  const dims = parseSize(sizeRaw);
  if (dims.length !== 1 || !PER_ZONE_RE.test(sizeRaw)) return dims;
  return [{ ...dims[0], label: dims[0].label ?? '全區', whole: true }];
}

/**
 * Orders "A區" < "B區" and "區2" < "區10". Compares by code unit rather than locale so the result
 * is the same on every machine and Node version.
 */
export function naturalCompare(a: string, b: string): number {
  const split = (t: string) => t.match(/\d+|\D+/g) ?? [];
  const pa = split(a);
  const pb = split(b);
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const [x, y] = [pa[i], pb[i]];
    const bothNumbers = /^\d/.test(x) && /^\d/.test(y);
    const diff = bothNumbers ? Number(x) - Number(y) : x < y ? -1 : x > y ? 1 : 0;
    if (diff !== 0) return diff;
  }
  return pa.length - pb.length;
}
