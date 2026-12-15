import { describe, expect, it } from 'vitest';
import type { Camp, Dim, FitLevel, Item, Plan, Zone, ZoneMatch } from '../../src/api';
import {
  breakdownLine,
  campNote,
  cityOptions,
  filteredLine,
  gearKey,
  gearSummary,
  groupMatches,
  headline,
  isCleanMatch,
  lookupView,
  sizedZoneCount,
  viewMatches,
  zoneStanding,
  type CampGroup,
  type LookupFilter,
  type ZoneGroup,
} from '../../src/ui/lookupResults';

const item = (id: number, over: Partial<Item> = {}): Item => ({
  id,
  kind: 'tent',
  shape: 'dome',
  name: '圓頂帳',
  l: 3,
  w: 2.5,
  h: 1.4,
  color: 0x6f8f72,
  x: 0,
  z: 0,
  rot: 0,
  ...over,
});

const plan = (items: Item[], ropeMargin = 0.5): Plan => ({ site: { l: 8, w: 5, surface: 'grass' }, items, ropeMargin });

const zone = (id: string, dims: Dim[] = [{ w: 5, l: 8 }], over: Partial<Zone> = {}): Zone => ({
  id,
  name: `${id}區`,
  surface: '草地',
  surfaceType: 'grass',
  roofed: false,
  kind: 'pitch',
  sizeRaw: '5x8',
  dims,
  count: 6,
  unit: '帳',
  ...over,
});

const camp = (id: string, city: string, zones: Zone[] = []): Camp => ({
  id,
  source: 'easycamp',
  name: `營區${id}`,
  city,
  district: '',
  features: [],
  url: `https://example.com/${id}`,
  hasLayoutMap: false,
  zones,
});

const match = (c: Camp, z: Zone, dim: Dim, fit: FitLevel = 'full', roofUnknown = false): ZoneMatch => ({
  camp: c,
  zone: z,
  dim,
  site: { l: dim.l, w: dim.w, surface: z.surfaceType, campId: c.id, zoneId: z.id },
  arrangement: { placements: [], fit },
  roofUnknown,
});

const ids = (groups: CampGroup[]) => groups.map((g) => [g.camp.id, g.zones.map((z) => [z.zone.id, z.matches.map((m) => `${m.dim.w}x${m.dim.l}`)])]);

describe('gearKey', () => {
  const base = plan([item(1), item(2, { kind: 'car', shape: 'suv', l: 4.6, w: 1.9, h: 1.7 })]);

  it('ignores where items are and how they look', () => {
    const moved = plan(base.items.map((i) => ({ ...i, x: i.x + 2, z: -1, rot: 90, name: '改名', color: 0xff0000 })));
    expect(gearKey(moved)).toBe(gearKey(base));
  });

  it('changes with anything that decides what fits', () => {
    const variants = [
      plan([item(1, { l: 3.1 }), base.items[1]]),
      plan([item(1, { w: 2.4 }), base.items[1]]),
      plan([item(1, { h: 2.2 }), base.items[1]]),
      plan([item(1, { shape: 'tunnel' }), base.items[1]]),
      plan([item(1, { kind: 'tarp', shape: 'hexa' }), base.items[1]]),
      plan(base.items, 0.3),
      plan([base.items[0]]),
      plan([...base.items, item(3, { kind: 'chair', shape: '' })]),
      // Same gear under new ids: cached arrangements would point at items that no longer exist.
      plan([item(5), { ...base.items[1], id: 6 }]),
    ];
    for (const v of variants) expect(gearKey(v)).not.toBe(gearKey(base));
  });
});

describe('gearSummary', () => {
  it('counts by kind and leaves out what is not there', () => {
    const items = [
      item(1),
      item(2),
      item(3, { kind: 'tarp', shape: 'hexa' }),
      item(4, { kind: 'table', shape: '' }),
      item(5, { kind: 'chair', shape: '' }),
      item(6, { kind: 'person', shape: '' }),
    ];
    expect(gearSummary(items)).toEqual(['帳篷 2', '天幕 1', '其他 3']);
    expect(gearSummary([item(1, { kind: 'car', shape: 'van' })])).toEqual(['車 1']);
  });
});

describe('sizedZoneCount', () => {
  it('counts pitch zones with a usable size only', () => {
    const camps = [
      camp('a', '苗栗縣', [zone('1'), zone('2', []), zone('3', [{ w: 3, l: 4 }, { w: 4.5, l: 4.9 }])]),
      camp('b', '南投縣', [zone('4', [{ w: 3, l: 3 }], { kind: 'furnished' })]),
    ];
    expect(sizedZoneCount(camps)).toBe(2);
  });

  it('leaves out zones whose only sizes the lookup skips', () => {
    const camps = [
      camp('a', '嘉義縣', [
        zone('1', [{ w: 6.6, l: 10, label: '炊事區' }]),
        zone('2', [{ w: 5, l: 8, h: 1.2 }]),
        zone('3', [{ w: 6.6, l: 10, label: '炊事區' }, { w: 6.6, l: 30, label: '全區', whole: true }]),
      ]),
    ];
    expect(sizedZoneCount(camps)).toBe(1);
  });
});

describe('what needs attention', () => {
  const a = camp('a', '新竹縣');
  const per: Dim = { w: 5, l: 8 };
  const whole: Dim = { w: 10, l: 30, label: '全區', whole: true };
  const z = (id: string, ...matches: [Dim, FitLevel?, boolean?][]): ZoneGroup => {
    const zz = zone(id);
    return { zone: zz, matches: matches.map(([dim, fit, roof]) => match(a, zz, dim, fit, roof)) };
  };
  const clean = z('clean', [whole], [per]);
  const wholeOnly = z('whole', [whole]);
  const wholeAndRope = z('whole-rope', [whole, 'body']);
  const rope = z('rope', [per, 'body']);
  const roof = z('roof', [per, 'full', true]);
  const mixed = z('mixed', [whole], [per, 'body']);
  const group = (...zones: ZoneGroup[]): CampGroup => ({ camp: a, zones });

  it('rates a zone by its best footprint', () => {
    expect([clean, wholeOnly, wholeAndRope, rope, roof, mixed].map(zoneStanding)).toEqual([
      'clean',
      'whole',
      'whole',
      'rope',
      'roof',
      'mixed',
    ]);
    expect(isCleanMatch(clean.matches[1])).toBe(true);
    expect(isCleanMatch(clean.matches[0])).toBe(false);
  });

  it('notes on a collapsed camp row when not every zone is a clean fit', () => {
    expect(campNote(group(clean))).toBeNull();
    expect(campNote(group(wholeOnly, wholeAndRope))).toBe('僅全區尺寸');
    expect(campNote(group(rope))).toBe('營繩會超出');
    expect(campNote(group(roof))).toBe('雨棚淨高未公布');
    expect(campNote(group(wholeOnly, rope))).toBe('皆需留意');
    expect(campNote(group(mixed))).toBe('需留意');
    expect(campNote(group(clean, wholeOnly))).toBe('1 區僅全區尺寸');
    expect(campNote(group(clean, rope, rope))).toBe('2 區營繩會超出');
    expect(campNote(group(clean, rope, roof))).toBe('2 區需留意');
  });

  it('breaks the headline down into clean fits and the rest, by reason', () => {
    expect(breakdownLine([], true)).toBeNull();
    expect(breakdownLine([group(clean, clean)], true)).toBe('全部以單一營位尺寸、含營繩放得下。');
    expect(breakdownLine([group(clean)], false)).toBe('全部以單一營位尺寸放得下。');
    expect(breakdownLine([group(clean, wholeOnly), group(rope, roof, mixed)], true)).toBe(
      '其中 1 區以單一營位尺寸、含營繩放得下；另 4 區需留意：僅全區尺寸 1 區、營繩會超出 1 區、雨棚淨高未公布 1 區、條件不一 1 區。',
    );
    expect(breakdownLine([group(wholeOnly, wholeAndRope)], false)).toBe('全部需留意：僅全區尺寸 2 區。');
  });
});

describe('lookupView', () => {
  const ready = { hasItems: true, loaded: true, loadFailed: false, key: 'k2', resultKey: 'k2', errorKey: null };

  it('shows results only for the gear in the plan now', () => {
    expect(lookupView(ready)).toBe('results');
    expect(lookupView({ ...ready, resultKey: 'k1' })).toBe('computing');
    expect(lookupView({ ...ready, resultKey: null })).toBe('computing');
    expect(lookupView({ ...ready, resultKey: 'k1', errorKey: 'k2' })).toBe('lookup-error');
    expect(lookupView({ ...ready, resultKey: 'k1', errorKey: 'k1' })).toBe('computing');
  });

  it('keeps a failed load on screen instead of reloading, and lets an empty plan win', () => {
    const notLoaded = { ...ready, loaded: false, resultKey: null };
    expect(lookupView(notLoaded)).toBe('loading');
    expect(lookupView({ ...notLoaded, loadFailed: true })).toBe('load-error');
    expect(lookupView({ ...notLoaded, loadFailed: true, hasItems: false })).toBe('empty');
    expect(lookupView({ ...ready, hasItems: false })).toBe('empty');
  });
});

describe('grouping, filtering and sorting matches', () => {
  const a = camp('a', '新竹縣');
  const b = camp('b', '苗栗縣');
  const c = camp('c', '新竹縣');
  const a1 = zone('a1');
  const a2 = zone('a2');
  const b1 = zone('b1');
  const c1 = zone('c1');
  const matches = [
    match(a, a1, { w: 3, l: 4 }),
    match(a, a1, { w: 4.5, l: 4.9 }, 'body'),
    match(a, a2, { w: 10, l: 30, label: '全區', whole: true }),
    match(b, b1, { w: 6, l: 9 }, 'body'),
    match(c, c1, { w: 5, l: 8 }),
  ];
  const all: LookupFilter = { city: '', fullOnly: false, sort: 'region' };

  it('groups footprints under their zone and zones under their camp, in input order', () => {
    expect(ids(groupMatches(matches))).toEqual([
      ['a', [['a1', ['3x4', '4.5x4.9']], ['a2', ['10x30']]]],
      ['b', [['b1', ['6x9']]]],
      ['c', [['c1', ['5x8']]]],
    ]);
  });

  it('filters by city and by guy lines fitting too', () => {
    expect(ids(viewMatches(matches, { ...all, city: '新竹縣' })).map(([id]) => id)).toEqual(['a', 'c']);
    expect(ids(viewMatches(matches, { ...all, fullOnly: true }))).toEqual([
      ['a', [['a1', ['3x4']], ['a2', ['10x30']]]],
      ['c', [['c1', ['5x8']]]],
    ]);
    expect(viewMatches(matches, { ...all, city: '苗栗縣', fullOnly: true })).toEqual([]);
  });

  it('puts the roomiest per-pitch footprints first and whole-area sizes last', () => {
    expect(ids(viewMatches(matches, { ...all, sort: 'roomy' }))).toEqual([
      ['b', [['b1', ['6x9']]]],
      ['c', [['c1', ['5x8']]]],
      ['a', [['a1', ['4.5x4.9', '3x4']], ['a2', ['10x30']]]],
    ]);
  });

  it('lists cities that have matches, with camp counts, keeping the selected one', () => {
    expect(cityOptions(matches, false, '')).toEqual([
      ['', '全部縣市'],
      ['新竹縣', '新竹縣（2）'],
      ['苗栗縣', '苗栗縣（1）'],
    ]);
    expect(cityOptions(matches, true, '苗栗縣')).toEqual([
      ['', '全部縣市'],
      ['苗栗縣', '苗栗縣（0）'],
      ['新竹縣', '新竹縣（2）'],
    ]);
  });

  it('counts zones, not footprints, and says what was checked', () => {
    const grouped = groupMatches(matches);
    expect(headline(grouped, 120)).toBe('在 120 區有公布尺寸的營位中，有 4 區放得下，分屬 3 個營區。');
    expect(headline([], 120)).toBe('在 120 區有公布尺寸的營位中，沒有找到放得下的排法。');
    expect(filteredLine(grouped, grouped)).toBeNull();
    expect(filteredLine(grouped, viewMatches(matches, { ...all, city: '新竹縣' }))).toBe('符合篩選條件：2 個營區、3 區。');
    expect(filteredLine(grouped, [])).toBe('沒有符合篩選條件的營位。');
  });
});
