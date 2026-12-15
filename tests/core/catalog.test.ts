import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry, ItemKind } from '../../src/api';

// The loaders memoise at module level, so every test gets a fresh copy of the module.
let catalog: typeof import('../../src/core/catalog');
beforeEach(async () => {
  vi.resetModules();
  catalog = await import('../../src/core/catalog');
});
afterEach(() => vi.unstubAllGlobals());

function stubFetch(respond: (url: string) => Response) {
  const fetch = vi.fn(async (url: string) => respond(url));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const entry: CatalogEntry = {
  id: 'snowpeak-sde-080',
  kind: 'tent',
  brand: 'Snow Peak',
  model: 'Amenity Dome M',
  nameZh: '舒適圓頂帳 M',
  lengthCm: 505,
  widthCm: 280,
  heightCm: 150,
  shape: 'dome-vestibule',
  capacity: '4-5',
  sourceUrl: 'https://example.com/amenity-dome',
  sourceType: 'manufacturer',
};

describe('genericPresets', () => {
  it('offers the typical sizes for each kind', () => {
    const sizes = (kind: ItemKind) => catalog.genericPresets(kind).map((p) => [p.name, p.shape, p.l, p.w, p.h]);
    expect(sizes('tent')).toEqual([
      ['圓頂帳（3–4 人）', 'dome', 2.7, 2.7, 1.7],
      ['圓頂帳（大）', 'dome', 3.0, 3.0, 1.85],
      ['小型帳（1–2 人）', 'dome', 2.1, 1.3, 1.05],
      ['隧道帳', 'tunnel', 5.2, 3.0, 2.0],
      ['一房一廳', 'tworoom', 5.6, 3.4, 2.1],
      ['屋型帳', 'cabin', 3.0, 3.0, 2.1],
      ['鐘型帳 4 m', 'bell', 4.0, 4.0, 2.5],
      ['金字塔帳', 'tipi', 4.2, 4.2, 2.6],
    ]);
    expect(sizes('tarp')).toEqual([
      ['六角天幕', 'hexa', 5.7, 5.0, 2.8],
      ['方形天幕 4×4', 'rect', 4.0, 4.0, 2.4],
      ['方形天幕 5×5', 'rect', 5.0, 5.0, 2.6],
    ]);
    expect(sizes('car')).toEqual([
      ['轎車', 'sedan', 4.7, 1.8, 1.45],
      ['休旅車', 'suv', 4.7, 1.85, 1.7],
      ['廂型車', 'van', 5.0, 1.95, 1.95],
    ]);
    expect(sizes('table')).toEqual([['摺疊桌', '', 1.2, 0.6, 0.7]]);
    expect(sizes('chair')).toEqual([['露營椅', '', 0.6, 0.55, 0.8]]);
    expect(sizes('person')).toEqual([['人（比例參考）', '', 0.5, 0.35, 1.7]]);
  });

  it('marks them generic and hands out copies', () => {
    const [first] = catalog.genericPresets('tent');
    expect(first.generic).toBe(true);
    first.l = 99;
    expect(catalog.genericPresets('tent')[0].l).toBe(2.7);
  });
});

describe('labels', () => {
  it('names every shape and kind', () => {
    for (const kind of ['tent', 'tarp', 'car'] as const) {
      for (const preset of catalog.genericPresets(kind)) expect(catalog.SHAPE_LABELS[preset.shape]).toBeTruthy();
    }
    expect(catalog.SHAPE_LABELS.tworoom).toBe('一房一廳');
    expect(Object.values(catalog.KIND_LABELS)).toEqual(['帳篷', '天幕', '車輛', '桌子', '椅子', '人物']);
  });
});

describe('presetFromEntry', () => {
  it('converts centimetres to metres and names the product', () => {
    expect(catalog.presetFromEntry(entry)).toMatchObject({
      kind: 'tent',
      shape: 'tworoom',
      name: 'Snow Peak 舒適圓頂帳 M',
      l: 5.05,
      w: 2.8,
      h: 1.5,
      generic: false,
      catalogId: 'snowpeak-sde-080',
      brand: 'Snow Peak',
      capacity: '4-5',
      sourceUrl: 'https://example.com/amenity-dome',
    });
    expect(catalog.presetFromEntry({ ...entry, nameZh: null }).name).toBe('Snow Peak Amenity Dome M');
  });

  it.each([
    ['tent', 'dome', 'dome'],
    ['tent', 'dome-vestibule', 'tworoom'],
    ['tent', 'two-room', 'tworoom'],
    ['tent', 'tunnel', 'tunnel'],
    ['tent', 'bell', 'bell'],
    ['tent', 'tipi', 'tipi'],
    ['tent', 'cabin', 'cabin'],
    ['tent', 'popup', 'cabin'],
    ['tent', 'inflatable', 'cabin'],
    ['tent', 'other', 'cabin'],
    ['tarp', 'hexa-tarp', 'hexa'],
    ['tarp', 'rect-tarp', 'rect'],
    ['tarp', 'other', 'rect'],
  ] as const)('maps %s shape %s to %s', (kind, shape, expected) => {
    expect(catalog.presetFromEntry({ ...entry, kind, shape }).shape).toBe(expected);
  });
});

describe('loadBrandPresets', () => {
  it('resolves to [] when tents.json is missing', async () => {
    const fetch = stubFetch(() => new Response('Not found', { status: 404 }));
    expect(await catalog.loadBrandPresets()).toEqual([]);
    expect(fetch.mock.calls[0][0]).toMatch(/data\/tents\.json$/);
  });

  it('resolves to [] when the file is malformed', async () => {
    stubFetch(() => new Response('<!doctype html>', { status: 200 }));
    expect(await catalog.loadBrandPresets()).toEqual([]);
  });

  it('skips unusable entries and fetches only once', async () => {
    const file = { updatedAt: '2026-12-15', items: [entry, { ...entry, lengthCm: 'big' }, null] };
    const fetch = stubFetch(() => Response.json(file));
    const [first, second] = await Promise.all([catalog.loadBrandPresets(), catalog.loadBrandPresets()]);
    expect(first.map((p) => p.catalogId)).toEqual(['snowpeak-sde-080']);
    expect(second).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('loadCamps', () => {
  it('loads the real campsite database', async () => {
    const json = readFileSync(new URL('../../public/data/campsites.json', import.meta.url), 'utf-8');
    const fetch = stubFetch(() => new Response(json, { status: 200 }));
    const data = await catalog.loadCamps();
    expect(data.camps.length).toBeGreaterThan(100);
    expect(fetch.mock.calls[0][0]).toMatch(/data\/campsites\.json$/);
    expect(await catalog.loadCamps()).toBe(data);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects with a clear error, and retries on the next call', async () => {
    stubFetch(() => new Response('', { status: 500 }));
    await expect(catalog.loadCamps()).rejects.toThrow(/campsites\.json.*HTTP 500/);
    stubFetch(() => Response.json({ camps: 'nope' }));
    await expect(catalog.loadCamps()).rejects.toThrow('營區資料格式不正確');
  });
});
