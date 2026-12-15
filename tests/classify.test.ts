import { describe, expect, it } from 'vitest';
import { classifyKind, naturalCompare, zoneDims } from '../crawler/classify';

// Zone rows as published: name, surface, size, unit.
describe('classifyKind', () => {
  it('keeps pitches whose name only mentions a nearby building (real data)', () => {
    expect(classifyKind('木屋前景觀區', '木棧板', '6.5Mx4.5M', '帳')).toBe('pitch');
    expect(classifyKind('木屋VIP區', '雨棚木棧板', '5M*7M', '帳')).toBe('pitch');
    expect(classifyKind('雨棚區(木屋教室)', '雨棚(木屋教室)', '', '帳')).toBe('pitch');
    expect(classifyKind('房車區', '碎石', '5M*8M', '帳')).toBe('pitch');
  });

  it('still counts buildings as furnished when the surface is not ground, or the unit is a room (real data)', () => {
    expect(classifyKind('(8號)雙人小木屋(含衛浴)', '限住2人(無法加人)', '(需自備枕被)', '間')).toBe('furnished');
    expect(classifyKind('G區比漱伊6人房(含1營位/禁煙/禁止寵物)', '請參考商品圖', '附屬設施詳見公告', '區')).toBe('furnished');
    expect(classifyKind('四人雅房(含早餐)', '雅房', '詳見公告', '帳')).toBe('furnished');
    expect(classifyKind('木屋區', '草地', '', '棟')).toBe('furnished');
  });

  it('treats provided tents, pods and vehicles as furnished wherever they are named (real data)', () => {
    expect(classifyKind('涵管C區', '雨棚水管屋(內附床墊床包、電燈、電插座及電風扇)', '1.88Mx1.88M', '帳')).toBe('furnished');
    expect(classifyKind('海島空中帳篷(禁寵物)', '空中帳篷', '2.6Mx2.6M', '帳')).toBe('furnished');
    expect(classifyKind('室內營位(4人免裝備)', '免裝備露營', '請參閱商品說明', '帳')).toBe('furnished');
    expect(classifyKind('阿木蒙古包', '一帳一衛浴', '無附早餐', '帳')).toBe('furnished');
    expect(classifyKind('太空艙(2人)', '免裝備露營', '有衛浴', '台')).toBe('furnished');
    expect(classifyKind('6Mx6M區', '草皮', '6Mx6M 迷彩宮廷帳', '帳')).toBe('furnished');
  });

  it('leaves ordinary pitches alone', () => {
    expect(classifyKind('草地A區', '草皮', '6M*8M', '帳')).toBe('pitch');
    expect(classifyKind('A區(雨棚景觀區)', '雨棚+木棧板+碎石', '4Mx6M', '帳')).toBe('pitch');
  });
});

describe('zoneDims', () => {
  it('marks a size quoted per 區 as the whole area (real data)', () => {
    expect(zoneDims('長12M*寬3M /區')).toEqual([{ w: 3, l: 12, label: '全區', whole: true }]);
    expect(zoneDims('總尺寸10M*7M')).toEqual([{ w: 7, l: 10, label: '全區', whole: true }]);
  });

  it('does not guess for group areas that quote one tent\'s share (real data)', () => {
    expect(zoneDims('5M*8M')).toEqual([{ w: 5, l: 8 }]);
    expect(zoneDims('5M*9M/帳')).toEqual([{ w: 5, l: 9 }]);
    expect(zoneDims('4M*6M(每營位)')).toEqual([{ w: 4, l: 6 }]);
    expect(zoneDims('3M*4M+4.5M*4.9M')).toEqual([{ w: 3, l: 4 }, { w: 4.5, l: 4.9 }]);
  });
});

describe('naturalCompare', () => {
  it('orders zone names the way a person would list them', () => {
    const names = ['C區', 'A區(雨棚水泥)', 'B10', 'B2', 'D區(雨棚水泥)', 'A區'];
    expect([...names].sort(naturalCompare)).toEqual(['A區', 'A區(雨棚水泥)', 'B2', 'B10', 'C區', 'D區(雨棚水泥)']);
  });

  it('is a consistent ordering', () => {
    expect(naturalCompare('A區', 'A區')).toBe(0);
    expect(Math.sign(naturalCompare('B2', 'B10'))).toBe(-Math.sign(naturalCompare('B10', 'B2')));
  });
});
