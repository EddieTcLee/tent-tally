import { describe, expect, it } from 'vitest';
import { isPickedDim, sortByCity, usableCamps } from '../../src/ui/campRecords';

const zone = {
  id: 'z1',
  name: 'A區草地',
  surface: '草地',
  surfaceType: 'grass',
  roofed: false,
  kind: 'pitch',
  sizeRaw: '10x10',
  dims: [{ w: 10, l: 10 }],
  count: 8,
  unit: '帳',
};
const camp = {
  id: 'c1',
  source: 'easycamp',
  name: '好營區',
  city: '新竹縣',
  district: '尖石鄉',
  features: [],
  url: 'https://example.com/c1',
  hasLayoutMap: false,
  zones: [zone],
};

describe('usableCamps', () => {
  it('keeps good records as they are', () => {
    expect(usableCamps([camp])).toEqual([{ ...camp, altitude: undefined }]);
  });

  it('skips records the list cannot show instead of failing', () => {
    const bad = [null, 42, 'x', { ...camp, name: undefined }, { ...camp, id: 7 }, { ...camp, zones: 'none' }];
    expect(usableCamps([...bad, camp]).map((c) => c.id)).toEqual(['c1']);
  });

  it('fills in missing optional text and drops broken zones and sizes', () => {
    const [c] = usableCamps([
      {
        id: 'c2',
        name: '少資料營區',
        zones: [
          null,
          { id: 'z', name: '雨棚區', roofed: true, surfaceType: 'lava', dims: [{ w: 3 }, { w: 5, l: 'x' }, { w: 5, l: 8, h: 2.4 }] },
        ],
      },
    ]);
    expect(c).toMatchObject({ city: '', district: '', url: '', hasLayoutMap: false, features: [] });
    expect(c.zones).toEqual([
      {
        id: 'z',
        name: '雨棚區',
        surface: '',
        surfaceType: 'other',
        roofed: true,
        kind: 'pitch',
        sizeRaw: '',
        dims: [{ w: 5, l: 8, h: 2.4 }],
        count: null,
        unit: null,
      },
    ]);
  });
});

describe('sortByCity', () => {
  it('orders camps north to south, unknown cities last, otherwise keeping their order', () => {
    const at = (id: string, city: string) => ({ ...camp, id, city });
    const sorted = sortByCity(usableCamps([at('a', ''), at('b', '南投縣'), at('c', '臺北市'), at('d', '新竹縣'), at('e', '南投縣')]));
    expect(sorted.map((c) => c.id)).toEqual(['c', 'd', 'b', 'e', 'a']);
  });
});

describe('isPickedDim', () => {
  const site = { l: 10, w: 5, surface: 'grass' as const, campId: 'c1', zoneId: 'z1' };
  it('matches the footprint the pitch came from, and nothing after a resize', () => {
    expect(isPickedDim(site, 'c1', 'z1', { w: 5, l: 10 })).toBe(true);
    expect(isPickedDim(site, 'c1', 'z1', { w: 5, l: 8 })).toBe(false);
    expect(isPickedDim(site, 'c1', 'z2', { w: 5, l: 10 })).toBe(false);
    expect(isPickedDim({ ...site, campId: undefined, zoneId: undefined }, 'c1', 'z1', { w: 5, l: 10 })).toBe(false);
  });
});
