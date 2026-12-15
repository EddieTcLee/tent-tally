import { describe, expect, it } from 'vitest';
import { checkPlan } from '../../src/core/check';
import { item, plan } from './helpers';

// A typical 5 × 8 m pitch: 8 m along X, 5 m along Z.
const twoRoom = (fields = {}) => item({ id: 1, kind: 'tent', shape: 'tworoom', name: '一房一廳', l: 5.6, w: 3.4, h: 2.1, ...fields });

describe('checkPlan', () => {
  it('is ok for an empty plan and lists every item in byItem', () => {
    expect(checkPlan(plan()).status).toBe('ok');
    const result = checkPlan(plan({ items: [twoRoom(), item({ id: 2, kind: 'chair', l: 0.6, w: 0.55, x: 3.5 })] }));
    expect(result.status).toBe('ok');
    expect(result.issues).toEqual([]);
    expect([...result.byItem]).toEqual([
      [1, 'ok'],
      [2, 'ok'],
    ]);
  });

  describe('outside', () => {
    it('fits a 5.6 × 3.4 tent lengthwise but not crosswise', () => {
      expect(checkPlan(plan({ items: [twoRoom()] })).status).toBe('ok');
      const result = checkPlan(plan({ items: [twoRoom({ rot: 90 })] }));
      expect(result.status).toBe('error');
      expect(result.issues).toEqual([
        { itemId: 1, level: 'error', code: 'outside', message: '「一房一廳」超出營位 30 cm' },
      ]);
      expect(result.byItem.get(1)).toBe('error');
    });

    it('reports the overhang in whole cm and tolerates up to half a centimetre', () => {
      const dome = (x: number) => item({ kind: 'tent', name: '圓頂帳', l: 2.7, w: 2.7, x });
      expect(checkPlan(plan({ items: [dome(2.654)] })).issues).toEqual([]);
      expect(checkPlan(plan({ items: [dome(3.0)] })).issues[0].message).toBe('「圓頂帳」超出營位 35 cm');
    });

    it('applies to tarps too, and names an unnamed item by its kind', () => {
      const tarp = item({ kind: 'tarp', shape: 'hexa', l: 5.7, w: 5, x: 2 });
      expect(checkPlan(plan({ items: [tarp] })).issues[0].message).toBe('「天幕」超出營位 85 cm');
    });
  });

  describe('rope-outside', () => {
    it('warns when the tent fits but its guy-line margin does not', () => {
      expect(checkPlan(plan({ items: [twoRoom()], ropeMargin: 0.5 })).status).toBe('ok');
      const result = checkPlan(plan({ items: [twoRoom()], ropeMargin: 1 }));
      expect(result.status).toBe('warn');
      expect(result.issues).toEqual([
        { itemId: 1, level: 'warn', code: 'rope-outside', message: '「一房一廳」營繩範圍超出營位 20 cm' },
      ]);
      expect(result.byItem.get(1)).toBe('warn');
    });

    it('is not reported when the body is already outside, or for non-tents', () => {
      const issues = checkPlan(plan({ items: [twoRoom({ rot: 90 })], ropeMargin: 1 })).issues;
      expect(issues.map((i) => i.code)).toEqual(['outside']);
      const car = item({ kind: 'car', l: 4.7, w: 1.8, x: 1.6 });
      expect(checkPlan(plan({ items: [car], ropeMargin: 1 })).status).toBe('ok');
    });

    it('is off when the margin is 0', () => {
      expect(checkPlan(plan({ items: [twoRoom({ x: 1.2 })] })).status).toBe('ok');
    });
  });

  describe('overlap', () => {
    it('reports one error per overlapping pair of ground items', () => {
      const tent = item({ id: 1, kind: 'tent', name: '圓頂帳', l: 2.7, w: 2.7, x: -2 });
      const car = item({ id: 2, kind: 'car', name: '休旅車', l: 4.7, w: 1.85, x: 1, z: 1 });
      const table = item({ id: 3, kind: 'table', l: 1.2, w: 0.6, x: 3, z: -2 });
      const result = checkPlan(plan({ items: [tent, car, table] }));
      expect(result.issues).toEqual([
        { itemId: 1, otherId: 2, level: 'error', code: 'overlap', message: '「圓頂帳」與「休旅車」重疊' },
      ]);
      expect(result.byItem.get(1)).toBe('error');
      expect(result.byItem.get(2)).toBe('error');
      expect(result.byItem.get(3)).toBe('ok');
    });

    it('never counts a tarp, which hangs overhead', () => {
      const tarp = item({ id: 1, kind: 'tarp', shape: 'hexa', l: 5.7, w: 5 });
      const tent = item({ id: 2, kind: 'tent', l: 2.7, w: 2.7 });
      const tarp2 = item({ id: 3, kind: 'tarp', l: 4, w: 4 });
      expect(checkPlan(plan({ items: [tarp, tent, tarp2] })).status).toBe('ok');
    });

    it('allows items placed edge to edge', () => {
      const a = item({ id: 1, kind: 'tent', l: 2, w: 2, x: -1 });
      const b = item({ id: 2, kind: 'car', l: 4, w: 2, x: 2 });
      expect(checkPlan(plan({ items: [a, b] })).status).toBe('ok');
    });
  });

  describe('too-tall', () => {
    const roofed = { l: 8, w: 5, surface: 'deck' as const, roofH: 2 };

    it('flags tents, tarps and cars taller than the shelter', () => {
      const result = checkPlan(plan({ site: roofed, items: [twoRoom()] }));
      expect(result.issues).toEqual([
        { itemId: 1, level: 'error', code: 'too-tall', message: '「一房一廳」高 210 cm，超過雨棚淨高 200 cm' },
      ]);
      const tarp = item({ id: 2, kind: 'tarp', l: 4, w: 4, h: 2.4 });
      const van = item({ id: 3, kind: 'car', shape: 'van', l: 5, w: 1.95, h: 2.05, z: 1 });
      expect(checkPlan(plan({ site: roofed, items: [tarp, van] })).issues.map((i) => [i.itemId, i.code])).toEqual([
        [2, 'too-tall'],
        [3, 'too-tall'],
      ]);
    });

    it('ignores furniture, people, equal heights and open-air pitches', () => {
      const person = item({ id: 1, kind: 'person', l: 0.5, w: 0.35, h: 2.1 });
      const dome = item({ id: 2, kind: 'tent', l: 2.7, w: 2.7, h: 2, x: 2.5 });
      expect(checkPlan(plan({ site: roofed, items: [person, dome] })).status).toBe('ok');
      expect(checkPlan(plan({ items: [twoRoom()] })).status).toBe('ok');
    });
  });

  describe('roof-unknown', () => {
    const roofedUnknown = { l: 8, w: 5, surface: 'deck' as const, roofed: true };

    it('warns once per tent, tarp and car under a shelter whose height is not published', () => {
      const tarp = item({ id: 2, kind: 'tarp', name: '', l: 4, w: 4, h: 2.4 });
      const van = item({ id: 3, kind: 'car', shape: 'van', name: '廂型車', l: 5, w: 1.95, h: 2.05, x: 3.4 });
      const chair = item({ id: 4, kind: 'chair', l: 0.6, w: 0.55, h: 0.8, x: 5, z: -3 });
      const person = item({ id: 5, kind: 'person', l: 0.5, w: 0.35, h: 1.7, x: -5, z: 3 });
      const site = { ...roofedUnknown, l: 12, w: 8 };
      const result = checkPlan(plan({ site, items: [twoRoom({ x: -2.5 }), tarp, van, chair, person] }));
      expect(result.status).toBe('warn');
      expect(result.issues).toEqual([
        { itemId: 1, level: 'warn', code: 'roof-unknown', message: '「一房一廳」高 210 cm，雨棚淨高未公布，請向營區確認' },
        { itemId: 2, level: 'warn', code: 'roof-unknown', message: '「天幕」高 240 cm，雨棚淨高未公布，請向營區確認' },
        { itemId: 3, level: 'warn', code: 'roof-unknown', message: '「廂型車」高 205 cm，雨棚淨高未公布，請向營區確認' },
      ]);
      expect(result.byItem.get(4)).toBe('ok');
      expect(result.byItem.get(5)).toBe('ok');
    });

    it('gives way to the real check when the height is known, and is silent in the open air', () => {
      const known = checkPlan(plan({ site: { ...roofedUnknown, roofH: 2 }, items: [twoRoom()] }));
      expect(known.issues.map((i) => i.code)).toEqual(['too-tall']);
      expect(checkPlan(plan({ site: { ...roofedUnknown, roofH: 2.5 }, items: [twoRoom()] })).status).toBe('ok');
      expect(checkPlan(plan({ site: { ...roofedUnknown, roofed: false }, items: [twoRoom()] })).status).toBe('ok');
      expect(checkPlan(plan({ items: [twoRoom()] })).status).toBe('ok');
    });

    it('does not hide a worse problem', () => {
      const result = checkPlan(plan({ site: roofedUnknown, items: [twoRoom({ rot: 90 })] }));
      expect(result.status).toBe('error');
      expect(result.issues.map((i) => i.code)).toEqual(['outside', 'roof-unknown']);
    });
  });

  describe('round tents', () => {
    // A 4 m bell tent; the outline must never be smaller than the tent, whichever way it is turned.
    const bell = (fields = {}) => item({ id: 1, kind: 'tent', shape: 'bell', name: '鐘型帳', l: 4, w: 4, h: 2.5, ...fields });
    const square = (side: number) => ({ l: side, w: side, surface: 'grass' as const });
    const ROTATIONS = [0, 5, 11.25, 22.5, 45, 90];

    it('fits a pitch exactly its own size, unrotated or turned 90°', () => {
      for (const rot of [0, 90]) expect(checkPlan(plan({ site: square(4), items: [bell({ rot })] })).status).toBe('ok');
    });

    it('does not fit a 3.93 m pitch at any rotation', () => {
      for (const rot of ROTATIONS) {
        const result = checkPlan(plan({ site: square(3.93), items: [bell({ rot })] }));
        expect(result.issues.map((i) => i.code), `rot ${rot}`).toEqual(['outside']);
      }
    });

    it('overlaps a second bell 3.93 m away at any rotation', () => {
      for (const rot of ROTATIONS) {
        const items = [bell({ x: -1.965, rot }), bell({ id: 2, x: 1.965, rot })];
        const result = checkPlan(plan({ site: { l: 12, w: 6, surface: 'grass' }, items }));
        expect(result.issues.map((i) => i.code), `rot ${rot}`).toEqual(['overlap']);
      }
    });

    it('warns about guy lines that reach past a 4.94 m pitch at any rotation', () => {
      // 4 m + 2 × 0.5 m rope margin = 5 m > 4.94 m
      for (const rot of ROTATIONS) {
        const result = checkPlan(plan({ site: square(4.94), items: [bell({ rot })], ropeMargin: 0.5 }));
        expect(result.issues.map((i) => i.code), `rot ${rot}`).toEqual(['rope-outside']);
      }
    });

    it('treats a tipi as its whole bounding rectangle', () => {
      // A 4.4 × 3.8 m tipi turned 45° reaches (4.4 + 3.8) / 2√2 ≈ 2.90 m from its centre on both axes.
      const tipi = item({ kind: 'tent', shape: 'tipi', name: '印地安帳', l: 4.4, w: 3.8, h: 2.8, rot: 45 });
      expect(checkPlan(plan({ site: square(5.75), items: [tipi] })).issues.map((i) => i.code)).toEqual(['outside']);
      expect(checkPlan(plan({ site: square(5.8), items: [tipi] })).status).toBe('ok');
      expect(checkPlan(plan({ site: { l: 4.4, w: 3.8, surface: 'grass' }, items: [{ ...tipi, rot: 0 }] })).status).toBe('ok');
    });
  });

  it('takes the worst level overall and per item', () => {
    const tent = twoRoom({ x: 1.1 }); // fits (reaches 3.9), but 1 m rope margin does not
    const car = item({ id: 2, kind: 'car', l: 4.7, w: 1.8, x: -3, z: 2.5 }); // half outside
    const result = checkPlan(plan({ items: [tent, car], ropeMargin: 1 }));
    expect(result.status).toBe('error');
    expect(result.byItem.get(1)).toBe('error'); // rope warning + overlap error
    expect(result.byItem.get(2)).toBe('error');
    expect(result.issues.map((i) => i.code).sort()).toEqual(['outside', 'overlap', 'rope-outside']);
  });
});
