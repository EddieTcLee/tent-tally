import { describe, expect, it } from 'vitest';
import { parseSize } from '../crawler/parseSize';

// Every input below is wording actually published on campsite pages.
describe('parseSize', () => {
  it('reads a plain footprint and puts the shorter side first', () => {
    expect(parseSize('5M*8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('7.5M*8M')).toEqual([{ w: 7.5, l: 8 }]);
    expect(parseSize('6M*12M')).toEqual([{ w: 6, l: 12 }]);
    expect(parseSize('2.8M*10M')).toEqual([{ w: 2.8, l: 10 }]);
  });

  it('accepts x, × and full-width characters as separators', () => {
    expect(parseSize('7Mx7M 附帳篷、客廳帳、桌椅等(詳見公告)')).toEqual([{ w: 7, l: 7 }]);
    expect(parseSize('5M×8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('５Ｍ＊８Ｍ')).toEqual([{ w: 5, l: 8 }]);
  });

  it('strips 長/寬 prefixes', () => {
    expect(parseSize('長12M*寬3M /區')).toEqual([{ w: 3, l: 12 }]);
  });

  it('reads clear height written as a third factor', () => {
    expect(parseSize('3.6M*3.6M*2.8H(高)')).toEqual([{ w: 3.6, l: 3.6, h: 2.8 }]);
    expect(parseSize('5M*4M*2.8H(高)')).toEqual([{ w: 4, l: 5, h: 2.8 }]);
  });

  it('reads clear height written separately', () => {
    expect(parseSize('5.4M*6M 高3M')).toEqual([{ w: 5.4, l: 6, h: 3 }]);
    expect(parseSize('4M*8M 高3M')).toEqual([{ w: 4, l: 8, h: 3 }]);
  });

  it('keeps several footprints with their labels', () => {
    expect(parseSize('3M*3M主帳+3M*3.6M客廳帳')).toEqual([
      { w: 3, l: 3, label: '主帳' },
      { w: 3, l: 3.6, label: '客廳帳' },
    ]);
  });

  it('does not treat a trailing remark as a label', () => {
    expect(parseSize('5M*8M (每帳一層)')).toEqual([{ w: 5, l: 8 }]);
  });

  it('names footprints from the words before them', () => {
    expect(parseSize('棧板3M*3M 可使用空間5M*8M')).toEqual([
      { w: 3, l: 3, label: '棧板' },
      { w: 5, l: 8, label: '可使用空間' },
    ]);
    expect(parseSize('5M*8M(含石棧板3M*3M)')).toEqual([{ w: 5, l: 8 }, { w: 3, l: 3, label: '石棧板' }]);
    expect(parseSize('上層6*6M+下層3*6M')).toEqual([
      { w: 6, l: 6, label: '上層' },
      { w: 3, l: 6, label: '下層' },
    ]);
    expect(parseSize('每帳4M*8M')).toEqual([{ w: 4, l: 8 }]);
  });

  it('marks sizes that describe the whole zone rather than one pitch', () => {
    expect(parseSize('總尺寸10M*20M')).toEqual([{ w: 10, l: 20, label: '全區', whole: true }]);
    expect(parseSize('(總)6M*30M')).toEqual([{ w: 6, l: 30, label: '全區', whole: true }]);
    expect(parseSize('12X7公尺(全區)')).toEqual([{ w: 7, l: 12, label: '全區', whole: true }]);
    expect(parseSize('19Mx8Mx4.5H(最高點)/整區')).toEqual([{ w: 8, l: 19, h: 4.5, label: '全區', whole: true }]);
    expect(parseSize('6Mx8M (帳篷位置:6Mx6M、總尺寸:12Mx19M)')).toEqual([
      { w: 6, l: 8 },
      { w: 6, l: 6, label: '帳篷位置' },
      { w: 12, l: 19, label: '全區', whole: true },
    ]);
    expect(parseSize('5M*10M (另有包區可選)')).toEqual([{ w: 5, l: 10 }]);
  });

  it('uses the lowest height when several are stated', () => {
    expect(parseSize('4.8M*4.5M(前高280cm，後高240cm)')).toEqual([{ w: 4.5, l: 4.8, h: 2.4 }]);
    expect(parseSize('5.5mx5m(前高3m/後高2.5m)')).toEqual([{ w: 5, l: 5.5, h: 2.5 }]);
    expect(parseSize('4M*4M (高2.75M-3.1M)')).toEqual([{ w: 4, l: 4, h: 2.75 }]);
  });

  it('reads colloquial heights such as 2米6', () => {
    expect(parseSize('4M*11M(高約2米6左右)')).toEqual([{ w: 4, l: 11, h: 2.6 }]);
    expect(parseSize('4.5M*8M(水泥深度3M，高2.2M)')).toEqual([{ w: 4.5, l: 8, h: 2.2 }]);
    expect(parseSize('下層8.5mx5.5mx高2.5')).toEqual([{ w: 5.5, l: 8.5, h: 2.5, label: '下層' }]);
  });

  it('takes the narrower end of a tapering side', () => {
    expect(parseSize('總尺寸:9/15Mx22')).toEqual([{ w: 9, l: 22, label: '全區', whole: true }]);
  });

  it('leaves irregular shapes unparsed rather than guessing', () => {
    expect(parseSize('總尺寸(4.5m+7.5m)×20m')).toEqual([]);
    expect(parseSize('4米')).toEqual([]);
  });

  it('converts centimetres', () => {
    expect(parseSize('300*300cm')).toEqual([{ w: 3, l: 3 }]);
    expect(parseSize('500x800')).toEqual([{ w: 5, l: 8 }]);
  });

  it('returns nothing when no dimensions are given', () => {
    expect(parseSize('')).toEqual([]);
    expect(parseSize('詳請見商品資訊')).toEqual([]);
    expect(parseSize('請參閱商品說明')).toEqual([]);
    expect(parseSize('附帳篷、客廳帳、冷氣、桌椅等(詳見公告)')).toEqual([]);
  });

  it('ignores implausible numbers', () => {
    expect(parseSize('2*0.5')).toEqual([]);
  });
});

// Wordings that used to parse larger (or taller) than reality. A false "it fits" is the worst
// outcome, so whatever is unclear is left out and the app falls back to manual entry.
describe('parseSize, when in doubt', () => {
  describe('an unmarked third value', () => {
    it('is not a height when it is as large as the sides: the whole footprint is unclear (real data)', () => {
      expect(parseSize('總尺寸7.5M*7.5M*8M')).toEqual([]);
      expect(parseSize('總尺寸13M*13M*11M')).toEqual([]);
    });

    it('is not a height when it counts tents', () => {
      expect(parseSize('3M*3M*2帳')).toEqual([]);
      expect(parseSize('4M*5M*2頂')).toEqual([]);
    });

    it('is a height when it is plausible as one (real data)', () => {
      expect(parseSize('2.8M*6.2M*2.3M')).toEqual([{ w: 2.8, l: 6.2, h: 2.3 }]);
      expect(parseSize('6M*7M*3.3M')).toEqual([{ w: 6, l: 7, h: 3.3 }]);
      expect(parseSize('3M*6M*2.3M(2棚1位)')).toEqual([{ w: 3, l: 6, h: 2.3 }]);
      expect(parseSize('6Mx4Mx4M(高)')).toEqual([{ w: 4, l: 6, h: 4 }]);
      expect(parseSize('4.5M*8M*高2.4M')).toEqual([{ w: 4.5, l: 8, h: 2.4 }]);
    });

    it('is not a height when it is the height of something else', () => {
      expect(parseSize('5Mx8Mx1.5M高圍籬')).toEqual([]);
    });
  });

  it('drops a footprint in a unit it does not know instead of reading metres', () => {
    expect(parseSize('10x10尺')).toEqual([]);
    expect(parseSize('10x12呎')).toEqual([]);
    expect(parseSize('3x4坪')).toEqual([]);
    expect(parseSize('10x12ft')).toEqual([]);
    expect(parseSize('10ftx12ft')).toEqual([]);
    expect(parseSize('5M*8M 高6尺')).toEqual([{ w: 5, l: 8 }]);
  });

  it('takes the smaller end of a range, written with any separator', () => {
    expect(parseSize('5~6Mx8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('5～6Mx8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('3.5~4M*6M')).toEqual([{ w: 3.5, l: 6 }]);
    expect(parseSize('5-6Mx8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('5至6Mx8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('5到6Mx8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('5M~6Mx8M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('8Mx6~5M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('9/15Mx22M')).toEqual([{ w: 9, l: 22 }]);
    // A height range still gives its lower end (real data).
    expect(parseSize('4M*4M (高2.75M-3.1M)')).toEqual([{ w: 4, l: 4, h: 2.75 }]);
    expect(parseSize('4M*4M (高3.1M~2.75M)')).toEqual([{ w: 4, l: 4, h: 2.75 }]);
  });

  it('reads 3米5 as 3.5 m even when a footprint follows', () => {
    expect(parseSize('3米5x4米')).toEqual([{ w: 3.5, l: 4 }]);
    expect(parseSize('4米x3米5')).toEqual([{ w: 3.5, l: 4 }]);
  });

  it('drops unitless footprints too large to be metres', () => {
    expect(parseSize('50x60')).toEqual([]);
    expect(parseSize('3000x4000')).toEqual([]);
    expect(parseSize('4*8m(磚地3*3)')).toEqual([{ w: 4, l: 8 }, { w: 3, l: 3, label: '磚地' }]);
    expect(parseSize('50Mx10M')).toEqual([{ w: 10, l: 50 }]);
  });

  it('drops sizes of furniture rather than ground', () => {
    expect(parseSize('附6x7彈簧床1張及電扇 (詳見公告)')).toEqual([]); // real data
    expect(parseSize('6x7床墊')).toEqual([]);
    expect(parseSize('附2x1桌')).toEqual([]);
    expect(parseSize('附3x3帳篷')).toEqual([]);
    expect(parseSize('4.7M*6M (附地墊及桌椅)')).toEqual([{ w: 4.7, l: 6 }]); // real data
  });

  it('only reads a clear height with a height word in front, and not of something else', () => {
    expect(parseSize('3M x 4M 最高4人')).toEqual([{ w: 3, l: 4 }]);
    expect(parseSize('5.5Mx8.5M 1.5米高圍籬')).toEqual([{ w: 5.5, l: 8.5 }]);
    expect(parseSize('8M*10M(限高2M車輛)')).toEqual([{ w: 8, l: 10 }]);
    expect(parseSize('5M*8M 2.5M高')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('5M*8M 最高3M')).toEqual([{ w: 5, l: 8 }]);
    expect(parseSize('5M*8M 淨高2.4M')).toEqual([{ w: 5, l: 8, h: 2.4 }]);
    expect(parseSize('5M*8M 棚高:2.6M')).toEqual([{ w: 5, l: 8, h: 2.6 }]);
    expect(parseSize('5M*8M H2.8M')).toEqual([{ w: 5, l: 8, h: 2.8 }]);
    expect(parseSize('5M*8M 限高2.2M')).toEqual([{ w: 5, l: 8, h: 2.2 }]);
  });
});
