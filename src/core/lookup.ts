/** Reverse lookup (查帳): which pitches in the campsite database hold the user's gear. */
import type { Arrangement, Camp, Dim, Item, Site, Zone, ZoneMatch } from '../api';
import { findArrangement } from './arrange';
import { sanitizeSite, siteHolds } from './sanitize';

/**
 * The published size and clear height fit the site model exactly. Anything else would be clamped on
 * the way into the store (a 1.2 m shelter becomes 1.5 m, a 0.8 m pitch becomes 1 m), so a plan on it
 * would describe a different pitch from the one published: such footprints are never offered.
 */
export function isPlannableDim(dim: Dim): boolean {
  return siteHolds(dim.l, dim.w, dim.h);
}

/**
 * Labels that mark a footprint as an area beside the pitch rather than a place to set up: a cooking
 * area (「炊事區」「可使用草地炊事」), parking, paths, washrooms, shared facilities.
 */
const NOT_A_PITCH = /炊事|廚|烤|餐|停車|車位|車道|走道|通道|步道|衛浴|廁|浴|洗|水槽|遊戲|戲水|公共|共用|倉|儲/;
/**
 * Labels known to name a pitch or a part of one: the whole area (全區), the tent spot (帳篷位置, 主帳,
 * 客廳帳區), a surface (棧板, 碎石, 水泥板, 磚地), one level of a terraced pitch (上層 / 下層), the usable
 * space. A part smaller than the pitch can only hide a fit, never invent one.
 */
const PITCH_PART = /全區|帳|棧板|上層|下層|空間|碎石|水泥|磚|草地|草皮|營位|平台/;

/**
 * The footprint is somewhere to pitch. Unlabelled footprints are; a labelled one only when its label
 * is a known kind of pitch area and names nothing else. An unknown label counts as "not a pitch":
 * a missed fit is better than a fit reported for a parking space.
 */
export function isPitchFootprint(dim: Dim): boolean {
  if (dim.label === undefined) return true;
  return !NOT_A_PITCH.test(dim.label) && PITCH_PART.test(dim.label);
}

/**
 * The pitch exactly as the store keeps it once `dim` of `zone` is picked. For a footprint that
 * isPlannableDim() rejects the size comes out clamped, so callers check that first.
 */
export function siteFromZone(camp: Camp, zone: Zone, dim: Dim): Site {
  const site: Site = {
    l: dim.l,
    w: dim.w,
    surface: zone.surfaceType,
    campId: camp.id,
    zoneId: zone.id,
    label: `${camp.name} · ${zone.name}`,
  };
  if (dim.h !== undefined) site.roofH = dim.h;
  if (zone.roofed) site.roofed = true;
  return sanitizeSite(site, site);
}

/**
 * Pitches of the same size share one search (and one Arrangement object): the result depends only on
 * the size and the clear height, never on which camp the pitch belongs to.
 * Footprints the site model can't hold exactly, and labelled areas that aren't a place to pitch, are
 * skipped.
 */
export function findFittingZones(camps: readonly Camp[], items: readonly Item[], ropeMargin: number): ZoneMatch[] {
  if (items.length === 0) return [];
  const bySize = new Map<string, Arrangement | null>();
  const matches: ZoneMatch[] = [];
  for (const camp of camps) {
    for (const zone of camp.zones) {
      if (zone.kind !== 'pitch') continue;
      for (const dim of zone.dims) {
        if (!isPlannableDim(dim) || !isPitchFootprint(dim)) continue;
        const site = siteFromZone(camp, zone, dim);
        const size = `${site.l}×${site.w}×${site.roofH ?? '-'}`;
        let arrangement = bySize.get(size);
        if (arrangement === undefined) {
          arrangement = findArrangement(items, site, ropeMargin);
          bySize.set(size, arrangement);
        }
        if (!arrangement) continue;
        const roofUnknown = site.roofed === true && site.roofH === undefined;
        matches.push({ camp, zone, dim, site, arrangement, roofUnknown });
      }
    }
  }
  return matches;
}
