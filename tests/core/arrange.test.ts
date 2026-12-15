import { describe, expect, it } from 'vitest';
import type { Arrangement, Item, ItemKind, Site } from '../../src/api';
import { findArrangement } from '../../src/core/arrange';
import { genericPresets } from '../../src/core/catalog';
import { checkPlan } from '../../src/core/check';
import { worldFootprint } from '../../src/core/geometry2d';
import { bounds, item } from './helpers';

// A typical pitch: 8 m along X, 5 m along Z.
const pitch = (l = 8, w = 5, more: Partial<Site> = {}): Site => ({ l, w, surface: 'grass', ...more });
const twoRoom = (id = 1) => item({ id, kind: 'tent', shape: 'tworoom', l: 5.6, w: 3.4, h: 2.1 });
const dome = (id: number, size = 3) => item({ id, kind: 'tent', shape: 'dome', l: size, w: size, h: 1.8 });
const sedan = (id: number) => item({ id, kind: 'car', shape: 'sedan', l: 4.7, w: 1.8, h: 1.45 });
const suv = (id: number) => item({ id, kind: 'car', shape: 'suv', l: 4.7, w: 1.85, h: 1.7 });
const chair = (id: number) => item({ id, kind: 'chair', l: 0.6, w: 0.55, h: 0.8 });

/** Does the item's body reach into the tent's guy-line margin (bounding boxes, touching doesn't count)? */
function onGuyLines(it: Item, tent: Item, margin: number): boolean {
  const [ax0, ax1, az0, az1] = bounds(worldFootprint(it));
  const [bx0, bx1, bz0, bz1] = bounds(worldFootprint(tent, margin));
  return Math.min(ax1, bx1) - Math.max(ax0, bx0) > 1e-6 && Math.min(az1, bz1) - Math.max(az0, bz0) > 1e-6;
}

function applied(items: readonly Item[], arrangement: Arrangement): Item[] {
  return items.map((it, i) => ({ ...it, ...arrangement.placements[i] }));
}

/** The arrangement is checkPlan-clean and its fit level matches checkPlan's warnings. */
function expectSound(items: readonly Item[], site: Site, ropeMargin: number, arrangement: Arrangement) {
  expect(arrangement.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
  for (const p of arrangement.placements) expect([0, 90]).toContain(p.rot);
  const { issues } = checkPlan({ site, items: applied(items, arrangement), ropeMargin });
  expect(issues.filter((issue) => issue.level === 'error')).toEqual([]);
  expect(arrangement.fit).toBe(issues.some((issue) => issue.code === 'rope-outside') ? 'body' : 'full');
}

describe('findArrangement: known answers', () => {
  it('fits a 5.6 × 3.4 tent on 8 × 5 with its guy lines as long as 3.4 + 2 × margin ≤ 5', () => {
    for (const [margin, fit] of [
      [0, 'full'],
      [0.5, 'full'], // 6.6 × 4.4
      [0.8, 'full'], // 7.2 × 5.0, exactly
      [0.9, 'body'], // 5.2 across: the margin no longer fits either way round
      [2, 'body'],
    ] as const) {
      const found = findArrangement([twoRoom()], pitch(), margin);
      expect(found?.fit, `margin ${margin}`).toBe(fit);
      expectSound([twoRoom()], pitch(), margin, found!);
    }
  });

  it('puts a lone tent in the middle, lengthwise along the pitch', () => {
    expect(findArrangement([twoRoom()], pitch(), 0.5)?.placements).toEqual([{ id: 1, x: 0, z: 0, rot: 0 }]);
    // The same pitch listed the other way round: 8 m along Z.
    expect(findArrangement([twoRoom()], pitch(5, 8), 0.5)?.placements).toEqual([{ id: 1, x: 0, z: 0, rot: 90 }]);
  });

  it('fits two 3 × 3 domes and a 4.7 m car on 8 × 5, with guy lines only up to a 0.2 m margin', () => {
    const items = [dome(1), dome(2), sedan(3)];
    // 0.5 m: the domes need z within ±2.0 and 6 m of x within ±3.5. A car along X shares x with a dome,
    // so it needs 1.8 m of z beside one, but at most 4.5 − 3 = 1.5 m is left. A car along Z shares z with
    // both domes, so it needs 1.8 m of x beside them: 8 − 0.5 − 6 = 1.5 m left. Only the bodies fit.
    for (const [margin, fit] of [
      [0, 'full'],
      [0.2, 'full'],
      [0.5, 'body'],
    ] as const) {
      const found = findArrangement(items, pitch(), margin);
      expect(found?.fit, `margin ${margin}`).toBe(fit);
      expectSound(items, pitch(), margin, found!);
    }
  });

  it('never fits a 4 m bell tent on a 3.9 m square', () => {
    const bell = item({ id: 1, kind: 'tent', shape: 'bell', l: 4, w: 4, h: 2.5 });
    for (const margin of [0, 0.5]) expect(findArrangement([bell], pitch(3.9, 3.9), margin)).toBeNull();
    expect(findArrangement([bell], pitch(4, 4), 0)?.fit).toBe('full');
  });

  it('gives up at once on anything taller than a published clear height, but not on an unknown one', () => {
    const tent = twoRoom(); // 2.1 m
    expect(findArrangement([tent], pitch(8, 5, { roofH: 2.0, roofed: true }), 0)).toBeNull();
    expect(findArrangement([tent], pitch(8, 5, { roofH: 2.1, roofed: true }), 0)?.fit).toBe('full');
    expect(findArrangement([tent], pitch(8, 5, { roofed: true }), 0)?.fit).toBe('full');
    const tarp = item({ id: 2, kind: 'tarp', shape: 'hexa', l: 5.7, w: 5, h: 2.8 });
    expect(findArrangement([tarp], pitch(8, 5, { roofH: 2.5, roofed: true }), 0)).toBeNull();
    // Chairs are not checked against the roof.
    expect(findArrangement([item({ id: 3, kind: 'chair', h: 3 })], pitch(8, 5, { roofH: 2 }), 0)).not.toBeNull();
  });

  it('arranges an empty plan trivially', () => {
    expect(findArrangement([], pitch(), 0.5)).toEqual({ placements: [], fit: 'full' });
  });

  it('keeps a car against an edge and the tent lengthwise', () => {
    const items = [twoRoom(1), suv(2)];
    const site = pitch(10, 6);
    const found = findArrangement(items, site, 0.5)!;
    expectSound(items, site, 0.5, found);
    expect(found.placements[0].rot).toBe(0);
    const [minX, maxX, minZ, maxZ] = bounds(worldFootprint(applied(items, found)[1]));
    const atEdge = [-minX, maxX].some((v) => Math.abs(v - 5) < 1e-3) || [-minZ, maxZ].some((v) => Math.abs(v - 3) < 1e-3);
    expect(atEdge).toBe(true);
  });

  it('puts a tarp over the tent and keeps chairs off the guy lines when there is room', () => {
    const items = [twoRoom(1), item({ id: 2, kind: 'tarp', shape: 'hexa', l: 5.7, w: 5, h: 2.8 }), chair(3), chair(4)];
    const site = pitch(10, 7);
    const found = findArrangement(items, site, 0.5)!;
    expectSound(items, site, 0.5, found);
    const [tent, tarp, ...chairs] = applied(items, found);
    expect([tarp.x, tarp.z]).toEqual([tent.x, tent.z]);
    for (const c of chairs) expect(onGuyLines(c, tent, 0.5)).toBe(false);
  });

  it('still places chairs on the guy lines when that is the only room', () => {
    // 5.6 × 3.4 + 0.5 m guy lines on 7 × 4.5: outside the ropes only 0.2 m and 0.05 m strips are left.
    const items = [twoRoom(1), chair(2), chair(3)];
    const found = findArrangement(items, pitch(7, 4.5), 0.5);
    expect(found?.fit).toBe('full');
    expectSound(items, pitch(7, 4.5), 0.5, found!);
    const [tent, ...chairs] = applied(items, found!);
    expect(chairs.every((c) => onGuyLines(c, tent, 0.5))).toBe(true);
  });

  it('is deterministic', () => {
    const items = [twoRoom(1), dome(2, 2.7), suv(3), chair(4), chair(5), item({ id: 6, kind: 'table', l: 1.2, w: 0.6 })];
    const first = findArrangement(items, pitch(10, 6), 0.5);
    const copies = items.map((it) => ({ ...it }));
    expect(findArrangement(copies, pitch(10, 6), 0.5)).toEqual(first);
  });
});

describe('findArrangement: soundness', () => {
  /** mulberry32: a small seeded generator, so every run tests the same cases. */
  function random(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const KINDS: ItemKind[] = ['tent', 'tent', 'tent', 'car', 'tarp', 'table', 'chair', 'chair', 'person'];
  const MARGINS = [0, 0, 0.3, 0.5, 1];

  function generate(rand: () => number) {
    const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
    const scale = () => 0.7 + rand() * 0.6;
    const count = 1 + Math.floor(rand() * 7);
    const items = Array.from({ length: count }, (_, i) => {
      const preset = pick(genericPresets(pick(KINDS)));
      return item({ ...preset, id: i + 1, l: preset.l * scale(), w: preset.w * scale(), rot: pick([0, 45, 90]) });
    });
    const site: Site = { l: 3 + rand() * 11, w: 2.5 + rand() * 7, surface: 'grass' };
    if (rand() < 0.2) site.roofH = 1.8 + rand() * 1.5;
    if (rand() < 0.2) site.roofed = true;
    return { items, site, ropeMargin: pick(MARGINS) };
  }

  it('only ever returns arrangements that checkPlan accepts, with the right fit level', () => {
    const rand = random(20261216);
    const found = { full: 0, body: 0 };
    for (let n = 0; n < 600; n++) {
      const { items, site, ropeMargin } = generate(rand);
      const arrangement = findArrangement(items, site, ropeMargin);
      if (!arrangement) continue;
      found[arrangement.fit]++;
      expectSound(items, site, ropeMargin, arrangement);
    }
    // Make sure the property is exercised on plenty of real arrangements of both levels.
    expect(found.full).toBeGreaterThan(150);
    expect(found.body).toBeGreaterThan(20);
  });

  it('always finds a lone item wherever its box fits, at the best fit level there is', () => {
    const rand = random(7);
    for (let n = 0; n < 300; n++) {
      const { items, site, ropeMargin } = generate(rand);
      const lone = items[0];
      const boxFits = (margin: number) =>
        [0, 90].some((rot) => {
          const [minX, maxX, minZ, maxZ] = bounds(worldFootprint({ ...lone, x: 0, z: 0, rot }, margin));
          return maxX - minX <= site.l + 1e-9 && maxZ - minZ <= site.w + 1e-9;
        });
      const tooTall = site.roofH !== undefined && ['tent', 'tarp', 'car'].includes(lone.kind) && lone.h > site.roofH + 0.005;
      const ropes = lone.kind === 'tent' && ropeMargin > 0;
      const expected = tooTall || !boxFits(0) ? null : ropes && !boxFits(ropeMargin) ? 'body' : 'full';
      expect(findArrangement([lone], site, ropeMargin)?.fit ?? null).toBe(expected);
    }
  });

  it('stays bounded on the largest plans (60 items)', () => {
    const sixtyChairs = Array.from({ length: 60 }, (_, i) => chair(i + 1));
    const tenTents = Array.from({ length: 10 }, (_, i) => dome(100 + i, 1.5 + (i % 4) * 0.3));
    const start = performance.now();
    const chairs = findArrangement(sixtyChairs, pitch(), 0.5);
    const mixed = findArrangement([...tenTents, ...sixtyChairs.slice(0, 50)], pitch(20, 10), 0.5);
    expect(performance.now() - start).toBeLessThan(1000);
    expectSound(sixtyChairs, pitch(), 0.5, chairs!);
    expectSound([...tenTents, ...sixtyChairs.slice(0, 50)], pitch(20, 10), 0.5, mixed!);
    // 61 chairs' boxes (0.33 m² each) can't share 20 m².
    expect(findArrangement([...sixtyChairs, chair(99)], pitch(5, 4), 0)).toBeNull();
  });
});
