import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Camp, CampData, Dim, Item, Site, Zone } from '../../src/api';
import { checkPlan } from '../../src/core/check';
import { findFittingZones, isPitchFootprint, isPlannableDim, siteFromZone } from '../../src/core/lookup';
import { DEFAULT_PLAN, createStore } from '../../src/core/store';
import { item } from './helpers';

const zone = (fields: Partial<Zone> = {}): Zone => ({
  id: 'z1',
  name: 'A區草地',
  surface: '草地',
  surfaceType: 'grass',
  roofed: false,
  kind: 'pitch',
  sizeRaw: '5*8',
  dims: [{ w: 5, l: 8 }],
  count: 4,
  unit: '帳',
  ...fields,
});

const camp = (zones: Zone[], fields: Partial<Camp> = {}): Camp => ({
  id: 'easycamp-1',
  source: 'easycamp',
  name: '卡普休閒農莊',
  city: '桃園市',
  district: '復興區',
  features: [],
  url: 'https://example.invalid/1',
  hasLayoutMap: false,
  zones,
  ...fields,
});

const dome = (id = 1) => item({ id, kind: 'tent', shape: 'dome', l: 2.7, w: 2.7, h: 1.7 });
const twoRoom = (id = 2) => item({ id, kind: 'tent', shape: 'tworoom', l: 5.6, w: 3.4, h: 2.1 });
const suv = (id = 3) => item({ id, kind: 'car', shape: 'suv', l: 4.7, w: 1.85, h: 1.7 });
const hexa = (id = 4) => item({ id, kind: 'tarp', shape: 'hexa', l: 5.7, w: 5, h: 2.8 });

describe('siteFromZone', () => {
  it('builds the pitch with its origin', () => {
    const z = zone({ roofed: true, surfaceType: 'deck', dims: [{ w: 3.5, l: 7, h: 2.4 }] });
    expect(siteFromZone(camp([z]), z, z.dims[0])).toEqual({
      l: 7,
      w: 3.5,
      surface: 'deck',
      roofH: 2.4,
      roofed: true,
      campId: 'easycamp-1',
      zoneId: 'z1',
      label: '卡普休閒農莊 · A區草地',
    });
    const open = zone();
    expect(siteFromZone(camp([open]), open, open.dims[0])).toEqual({
      l: 8,
      w: 5,
      surface: 'grass',
      campId: 'easycamp-1',
      zoneId: 'z1',
      label: '卡普休閒農莊 · A區草地',
    });
  });

  it('gives exactly the site the 營位 tab used to commit for every real pitch', () => {
    // The object src/ui/sitePanel.ts built inline before siteFromZone existed.
    const inline = (c: Camp, z: Zone, dim: Dim): Site => ({
      l: dim.l,
      w: dim.w,
      surface: z.surfaceType,
      roofH: z.roofed ? dim.h : undefined,
      roofed: z.roofed || undefined,
      campId: c.id,
      zoneId: z.id,
      label: `${c.name} · ${z.name}`,
    });
    for (const c of realCamps()) {
      for (const z of c.zones) {
        for (const dim of z.dims) {
          const store = createStore();
          store.setSite(inline(c, z, dim));
          expect(siteFromZone(c, z, dim)).toEqual(store.get().site);
        }
      }
    }
  });

  it('is already what the store keeps, so picking it moves no item', () => {
    const z = zone({ roofed: true, dims: [{ w: 3, l: 4, h: 2.2 }] });
    const site = siteFromZone(camp([z]), z, z.dims[0]);
    const store = createStore({ ...DEFAULT_PLAN, site });
    store.setSite(site);
    expect(store.canUndo()).toBe(false);
  });
});

describe('findFittingZones', () => {
  it('returns nothing for an empty plan', () => {
    expect(findFittingZones(realCamps(), [], 0.5)).toEqual([]);
  });

  it('lists every pitch footprint the gear fits on, in database order, skipping furnished zones', () => {
    const small = zone({ id: 'small', dims: [{ w: 2, l: 3 }] });
    const both = zone({ id: 'both', dims: [{ w: 3, l: 4, label: '主帳' }, { w: 5, l: 8, label: '全區', whole: true }] });
    const cabin = zone({ id: 'cabin', kind: 'furnished', dims: [{ w: 5, l: 8 }] });
    const shelter = zone({ id: 'shelter', roofed: true, dims: [{ w: 5, l: 8 }] });
    const low = zone({ id: 'low', roofed: true, dims: [{ w: 5, l: 8, h: 1.5 }] });
    const camps = [camp([small, both]), camp([cabin, shelter, low], { id: 'easycamp-2' })];

    const matches = findFittingZones(camps, [dome()], 0.5);
    expect(matches.map((m) => [m.camp.id, m.zone.id, m.dim.label, m.arrangement.fit, m.roofUnknown])).toEqual([
      ['easycamp-1', 'both', '主帳', 'body', false],
      ['easycamp-1', 'both', '全區', 'full', false],
      ['easycamp-2', 'shelter', undefined, 'full', true],
    ]);
    expect(matches[1].site).toEqual(siteFromZone(camps[0], both, both.dims[1]));
  });

  it('searches each pitch size once', () => {
    const camps = [camp([zone({ id: 'a' }), zone({ id: 'b', surfaceType: 'gravel' })]), camp([zone({ id: 'c' })])];
    const [a, b, c] = findFittingZones(camps, [twoRoom(), suv()], 0.5);
    expect(b.arrangement).toBe(a.arrangement);
    expect(c.arrangement).toBe(a.arrangement);
    expect(b.site.surface).toBe('gravel');
  });
});

describe('findFittingZones on the real database', () => {
  const plans: Record<string, Item[]> = {
    'one dome': [dome()],
    'two-room tent': [twoRoom()],
    'two-room + SUV': [twoRoom(), suv()],
    'two-room + SUV + hexa tarp': [twoRoom(), suv(), hexa()],
    'two families': [
      twoRoom(),
      dome(1),
      suv(),
      hexa(),
      item({ id: 5, kind: 'car', shape: 'van', l: 5, w: 1.95, h: 1.95 }),
      item({ id: 6, kind: 'table', l: 1.2, w: 0.6, h: 0.7 }),
      ...[7, 8, 9, 10].map((id) => item({ id, kind: 'chair', l: 0.6, w: 0.55, h: 0.8 })),
    ],
  };

  it('only reports arrangements that checkPlan accepts, quickly', () => {
    const camps = realCamps();
    const start = performance.now();
    for (const margin of [0, 0.5]) {
      for (const [name, items] of Object.entries(plans)) {
        const matches = findFittingZones(camps, items, margin);
        expect(matches.length, name).toBeGreaterThan(0);
        for (const m of matches) {
          expect(m.zone.kind).toBe('pitch');
          expect(m.roofUnknown).toBe(m.site.roofed === true && m.site.roofH === undefined);
          const placed = items.map((it, i) => ({ ...it, ...m.arrangement.placements[i] }));
          const { issues } = checkPlan({ site: m.site, items: placed, ropeMargin: margin });
          expect(issues.filter((issue) => issue.level === 'error')).toEqual([]);
          expect(m.arrangement.fit).toBe(issues.some((issue) => issue.code === 'rope-outside') ? 'body' : 'full');
        }
      }
    }
    // 10 full lookups; typically ~100 ms in all on a laptop. Generous, to stay robust on slow CI.
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('finds a single tent on every pitch it fits on', () => {
    const camps = realCamps();
    const matched = new Set(findFittingZones(camps, [twoRoom()], 0).map((m) => m.dim));
    for (const c of camps) {
      for (const z of c.zones.filter((zz) => zz.kind === 'pitch')) {
        for (const dim of z.dims) {
          const fits = dim.l >= 5.6 && dim.w >= 3.4 && (dim.h === undefined || dim.h >= 2.1);
          const offered = isPlannableDim(dim) && isPitchFootprint(dim);
          expect(matched.has(dim), `${c.name} ${z.name} ${dim.l}×${dim.w}`).toBe(fits && offered);
        }
      }
    }
  });

  it('never offers a cooking area as a pitch', () => {
    const labels = new Set(findFittingZones(realCamps(), [dome()], 0).map((m) => m.dim.label));
    expect(labels.has('炊事區')).toBe(false);
    expect(labels.has('可使用草地炊事')).toBe(false);
    expect(labels.has('全區')).toBe(true);
  });
});

describe('isPitchFootprint', () => {
  it('sorts every label in the database into pitch areas and the rest', () => {
    const notPitches = new Set<string>();
    for (const c of realCamps()) {
      for (const z of c.zones) for (const dim of z.dims) if (!isPitchFootprint(dim)) notPitches.add(dim.label ?? '(none)');
    }
    expect([...notPitches].sort()).toEqual(['可使用草地炊事', '炊事區']);
  });

  it('keeps parts of a pitch and drops anything else, unknown labels included', () => {
    for (const label of ['全區', '主帳', '客廳帳區', '棧板', '石棧板', '雨棚棧板', '帳篷位置', '前方碎石', '水泥板', '磚地', '上層', '下層', '可使用空間']) {
      expect(isPitchFootprint({ l: 4, w: 3, label }), label).toBe(true);
    }
    for (const label of ['炊事區', '可使用草地炊事', '停車位', '停車場', '烤肉區', '共用廚房', '衛浴', '走道', '入口', '景觀台']) {
      expect(isPitchFootprint({ l: 4, w: 3, label }), label).toBe(false);
    }
    expect(isPitchFootprint({ l: 4, w: 3 })).toBe(true);
  });

  it('is applied by the lookup, not only the UI', () => {
    const z = zone({ dims: [{ w: 6.6, l: 30, label: '全區', whole: true }, { w: 6.6, l: 10, label: '炊事區' }] });
    const matches = findFittingZones([camp([z])], [dome()], 0);
    expect(matches.map((m) => m.dim.label)).toEqual(['全區']);
  });
});

describe('footprints the site model cannot hold exactly', () => {
  // The site model holds 1–60 m pitches and 1.5–8 m clear heights; sanitizeSite clamps anything else.
  const table = item({ id: 7, kind: 'table', l: 0.95, w: 0.9, h: 0.7 });
  const lowDome = item({ id: 8, kind: 'tent', l: 2.1, w: 1.5, h: 1.45 });

  it('are recognised', () => {
    expect(isPlannableDim({ l: 8, w: 5 })).toBe(true);
    expect(isPlannableDim({ l: 1, w: 1, h: 1.5 })).toBe(true);
    expect(isPlannableDim({ l: 60, w: 60, h: 8 })).toBe(true);
    expect(isPlannableDim({ l: 8, w: 5, h: 1.2 })).toBe(false);
    expect(isPlannableDim({ l: 8, w: 5, h: 9 })).toBe(false);
    expect(isPlannableDim({ l: 0.8, w: 0.5 })).toBe(false);
    expect(isPlannableDim({ l: 80, w: 5 })).toBe(false);
    expect(isPlannableDim({ l: Number.NaN, w: 5 })).toBe(false);
  });

  it('are never reported as a fit, even when the clamped pitch would hold the gear', () => {
    const low = zone({ id: 'low', roofed: true, dims: [{ w: 5, l: 8, h: 1.2 }] });
    const tiny = zone({ id: 'tiny', dims: [{ w: 0.5, l: 0.8 }] });
    const huge = zone({ id: 'huge', dims: [{ w: 5, l: 80 }] });
    const camps = [camp([low, tiny, huge])];
    // Clamped, these would be a 1.5 m shelter and a 1 × 1 m pitch: both "fit".
    expect(checkPlan({ site: siteFromZone(camps[0], low, low.dims[0]), items: [lowDome], ropeMargin: 0 }).status).toBe('ok');
    expect(siteFromZone(camps[0], tiny, tiny.dims[0])).toMatchObject({ l: 1, w: 1 });
    expect(findFittingZones(camps, [lowDome], 0)).toEqual([]);
    expect(findFittingZones(camps, [table], 0)).toEqual([]);
  });

  it('do not hide the zone’s other footprints', () => {
    const z = zone({ roofed: true, dims: [{ w: 5, l: 8, h: 1.2 }, { w: 5, l: 8, h: 2.2 }] });
    expect(findFittingZones([camp([z])], [lowDome], 0).map((m) => m.dim.h)).toEqual([2.2]);
  });
});

let cached: Camp[] | null = null;

function realCamps(): Camp[] {
  cached ??= (JSON.parse(readFileSync(new URL('../../public/data/campsites.json', import.meta.url), 'utf8')) as CampData).camps;
  return cached;
}
