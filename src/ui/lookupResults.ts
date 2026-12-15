/** Pure helpers behind the 查帳 tab: when to recompute, and how matches are filtered, grouped and counted. */
import type { Camp, Dim, Item, ItemKind, Plan, Zone, ZoneMatch } from '../api';
import { isPitchFootprint, isPlannableDim } from '../core/lookup';

/**
 * Everything the lookup's answer depends on: each item's kind, shape and size, and the rope margin.
 * Positions, rotations, names and colours are left out, since moving things around doesn't change
 * which pitches fit. Ids are in because the cached arrangements refer to items by id.
 */
export function gearKey(plan: Plan): string {
  const items = plan.items.map((i) => `${i.id}:${i.kind}:${i.shape}:${i.l}:${i.w}:${i.h}`);
  return [plan.ropeMargin, ...items].join('|');
}

/** What the 查帳 tab shows in place of results. */
export type LookupView = 'empty' | 'loading' | 'load-error' | 'computing' | 'lookup-error' | 'results';

export interface LookupState {
  hasItems: boolean;
  /** The campsite list is in. */
  loaded: boolean;
  /** The last load failed and the user hasn't asked to retry yet. */
  loadFailed: boolean;
  /** gearKey() of the plan now. */
  key: string;
  /** gearKey() the shown results were computed for; null before the first lookup. */
  resultKey: string | null;
  /** gearKey() whose lookup threw; null if none did. */
  errorKey: string | null;
}

/**
 * Which view the 查帳 tab shows. An empty plan wins over everything (also over a failed load);
 * a failed load stays on screen until the user retries; results computed for other gear are never
 * shown: until the lookup has run for the gear now in the plan, the tab says it's computing.
 */
export function lookupView(s: LookupState): LookupView {
  if (!s.hasItems) return 'empty';
  if (!s.loaded) return s.loadFailed ? 'load-error' : 'loading';
  if (s.resultKey === s.key) return 'results';
  if (s.errorKey === s.key) return 'lookup-error';
  return 'computing';
}

const SUMMARY_GROUPS: readonly (readonly [label: string, kinds: readonly ItemKind[]])[] = [
  ['帳篷', ['tent']],
  ['天幕', ['tarp']],
  ['車', ['car']],
  ['其他', ['table', 'chair', 'person']],
];

/** ["帳篷 2", "天幕 1", "車 1", "其他 3"]; kinds the plan doesn't have are left out. */
export function gearSummary(items: readonly Item[]): string[] {
  return SUMMARY_GROUPS.map(([label, kinds]) => [label, items.filter((i) => kinds.includes(i.kind)).length] as const)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${n}`);
}

/** Pitch zones that publish a usable size: the ones the lookup can check. */
export function sizedZoneCount(camps: readonly Camp[]): number {
  const checkable = (dim: Dim) => isPlannableDim(dim) && isPitchFootprint(dim);
  let n = 0;
  for (const camp of camps) for (const zone of camp.zones) if (zone.kind === 'pitch' && zone.dims.some(checkable)) n++;
  return n;
}

/**
 * How a zone fits, from its best footprint:
 *   'clean'  a single pitch's own size holds everything, guy lines included, under a known height (or open air)
 *   'whole'  only whole-area sizes (shared by several pitches, usually a 包區) hold it
 *   'roof'   only under a shelter whose clear height isn't published
 *   'rope'   only with guy lines crossing the pitch edge
 *   'mixed'  no clean fit, and no single one of the above applies to every footprint that fits
 */
export type ZoneStanding = 'clean' | 'whole' | 'roof' | 'rope' | 'mixed';
type Caveat = Exclude<ZoneStanding, 'clean'>;

export function isCleanMatch(m: ZoneMatch): boolean {
  return m.arrangement.fit === 'full' && !m.dim.whole && !m.roofUnknown;
}

/** In order of weight: a zone with several of these is named by the first. */
const CAVEATS: readonly (readonly [Caveat, (m: ZoneMatch) => boolean])[] = [
  ['whole', (m) => m.dim.whole === true],
  ['roof', (m) => m.roofUnknown],
  ['rope', (m) => m.arrangement.fit !== 'full'],
];

export function zoneStanding(z: ZoneGroup): ZoneStanding {
  if (z.matches.some(isCleanMatch)) return 'clean';
  for (const [caveat, applies] of CAVEATS) if (z.matches.every(applies)) return caveat;
  return 'mixed';
}

const CAVEAT_TEXT: Record<Caveat, string> = {
  whole: '僅全區尺寸',
  roof: '雨棚淨高未公布',
  rope: '營繩會超出',
  mixed: '需留意',
};

/**
 * Short note for a collapsed camp row when not every zone listed is a clean fit: "僅全區尺寸" when
 * none is and they share one reason, "2 區營繩會超出" when only some aren't. null when all are clean.
 */
export function campNote(group: CampGroup): string | null {
  const caveats = group.zones.map(zoneStanding).filter((s): s is Caveat => s !== 'clean');
  if (caveats.length === 0) return null;
  const kinds = new Set(caveats);
  const reason = kinds.size === 1 ? CAVEAT_TEXT[caveats[0]] : '需留意';
  if (caveats.length < group.zones.length) return `${caveats.length} 區${reason}`;
  return kinds.size === 1 ? reason : '皆需留意';
}

export type LookupSort = 'region' | 'roomy';

export interface LookupFilter {
  /** '' = every city. */
  city: string;
  /** Only matches where the guy-line margins fit too. */
  fullOnly: boolean;
  sort: LookupSort;
}

/** The footprints of one zone that fit. */
export interface ZoneGroup {
  zone: Zone;
  matches: ZoneMatch[];
}

export interface CampGroup {
  camp: Camp;
  zones: ZoneGroup[];
}

/** Groups matches by camp, then zone, keeping the order they came in. */
export function groupMatches(matches: readonly ZoneMatch[]): CampGroup[] {
  const camps = new Map<string, CampGroup>();
  const zones = new Map<string, ZoneGroup>();
  for (const m of matches) {
    let camp = camps.get(m.camp.id);
    if (!camp) camps.set(m.camp.id, (camp = { camp: m.camp, zones: [] }));
    const zoneKey = JSON.stringify([m.camp.id, m.zone.id]);
    let zone = zones.get(zoneKey);
    if (!zone) {
      zone = { zone: m.zone, matches: [] };
      zones.set(zoneKey, zone);
      camp.zones.push(zone);
    }
    zone.matches.push(m);
  }
  return [...camps.values()];
}

export function zoneTotal(groups: readonly CampGroup[]): number {
  return groups.reduce((n, g) => n + g.zones.length, 0);
}

/** The matches the user asked to see, grouped and in the chosen order. */
export function viewMatches(matches: readonly ZoneMatch[], filter: LookupFilter): CampGroup[] {
  const kept = matches.filter((m) => (!filter.fullOnly || m.arrangement.fit === 'full') && (!filter.city || m.camp.city === filter.city));
  const groups = groupMatches(kept);
  return filter.sort === 'roomy' ? sortRoomiestFirst(groups) : groups;
}

/**
 * Spare room of a footprint; the gear is the same everywhere, so the pitch's area orders it.
 * Whole-area footprints are shared by a whole zone, so their size says nothing about one booking:
 * they rank after every per-pitch footprint.
 */
const roominess = (m: ZoneMatch) => (m.dim.whole ? 0 : m.dim.l * m.dim.w);
const zoneRoominess = (z: ZoneGroup) => Math.max(...z.matches.map(roominess));
const campRoominess = (c: CampGroup) => Math.max(...c.zones.map(zoneRoominess));

function sortRoomiestFirst(groups: CampGroup[]): CampGroup[] {
  return groups
    .map((g) => ({
      camp: g.camp,
      zones: g.zones
        .map((z) => ({ zone: z.zone, matches: [...z.matches].sort((a, b) => roominess(b) - roominess(a)) }))
        .sort((a, b) => zoneRoominess(b) - zoneRoominess(a)),
    }))
    .sort((a, b) => campRoominess(b) - campRoominess(a));
}

/**
 * Options for the city filter: cities with matches (under the 含營繩 toggle) and how many camps each,
 * in the order the matches come in. A selected city that has dropped to none stays listed, so the
 * filter never changes behind the user's back.
 */
export function cityOptions(matches: readonly ZoneMatch[], fullOnly: boolean, selected: string): [value: string, text: string][] {
  const camps = new Map<string, Set<string>>();
  if (selected) camps.set(selected, new Set());
  for (const m of matches) {
    if (!m.camp.city || (fullOnly && m.arrangement.fit !== 'full')) continue;
    let ids = camps.get(m.camp.city);
    if (!ids) camps.set(m.camp.city, (ids = new Set()));
    ids.add(m.camp.id);
  }
  return [['', '全部縣市'], ...[...camps].map(([city, ids]): [string, string] => [city, `${city}（${ids.size}）`])];
}

/** What the numbers mean: zones ("區") with at least one fitting footprint, out of the sized ones checked. */
export function headline(all: readonly CampGroup[], checked: number): string {
  const zones = zoneTotal(all);
  return zones === 0
    ? `在 ${checked} 區有公布尺寸的營位中，沒有找到放得下的排法。`
    : `在 ${checked} 區有公布尺寸的營位中，有 ${zones} 區放得下，分屬 ${all.length} 個營區。`;
}

/**
 * How many of the zones in the headline fit cleanly and why the rest need a closer look; null when
 * nothing fits. `ropeChecked`: a guy-line margin was actually reserved (rope margin above zero and
 * at least one tent), so a clean fit can be said to include it.
 */
export function breakdownLine(all: readonly CampGroup[], ropeChecked: boolean): string | null {
  const counts = new Map<ZoneStanding, number>();
  for (const camp of all) {
    for (const z of camp.zones) {
      const standing = zoneStanding(z);
      counts.set(standing, (counts.get(standing) ?? 0) + 1);
    }
  }
  const zones = zoneTotal(all);
  if (zones === 0) return null;
  const clean = counts.get('clean') ?? 0;
  const cleanText = ropeChecked ? '以單一營位尺寸、含營繩放得下' : '以單一營位尺寸放得下';
  if (clean === zones) return `全部${cleanText}。`;
  const order: Caveat[] = ['whole', 'rope', 'roof', 'mixed'];
  const reasons = order
    .filter((c) => counts.has(c))
    .map((c) => `${c === 'mixed' ? '條件不一' : CAVEAT_TEXT[c]} ${counts.get(c)} 區`)
    .join('、');
  if (clean === 0) return `全部需留意：${reasons}。`;
  return `其中 ${clean} 區${cleanText}；另 ${zones - clean} 區需留意：${reasons}。`;
}

/** Second line, only while a filter hides some of the results; null otherwise. */
export function filteredLine(all: readonly CampGroup[], shown: readonly CampGroup[]): string | null {
  const zones = zoneTotal(shown);
  if (zones === zoneTotal(all)) return null;
  return zones === 0 ? '沒有符合篩選條件的營位。' : `符合篩選條件：${shown.length} 個營區、${zones} 區。`;
}
