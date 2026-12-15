import { describe, expect, it } from 'vitest';
import { usableCamps } from '../../src/ui/campRecords';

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
