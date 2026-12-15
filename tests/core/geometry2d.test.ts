import { describe, expect, it } from 'vitest';
import type { Pt } from '../../src/api';
import { HEXA_SHOULDER, localFootprint, overhang, polygonsOverlap, worldFootprint } from '../../src/core/geometry2d';
import { area, bounds, item } from './helpers';

const site = { l: 8, w: 5 };

function expectBounds(poly: Pt[], expected: [number, number, number, number]) {
  bounds(poly).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 9));
}

describe('localFootprint', () => {
  it('is a rectangle for box-like tents, rect tarps, cars and furniture', () => {
    for (const kind of ['tent', 'tarp', 'car', 'table', 'chair'] as const) {
      const poly = localFootprint(item({ kind, l: 3, w: 2 }));
      expect(poly).toHaveLength(4);
      expectBounds(poly, [-1.5, 1.5, -1, 1]);
    }
  });

  it('is the whole bounding rectangle for a tipi, whose polygonal floor reaches past its ellipse', () => {
    const poly = localFootprint(item({ kind: 'tent', shape: 'tipi', l: 4.4, w: 3.8 }));
    expect(poly).toHaveLength(4);
    expectBounds(poly, [-2.2, 2.2, -1.9, 1.9]);
    expect(area(poly)).toBeCloseTo(4.4 * 3.8, 9);
  });

  it('is a polygon around the ellipse for a bell tent (16 sides) and a person (8 sides)', () => {
    for (const [it, sides] of [
      [item({ kind: 'tent', shape: 'bell', l: 4, w: 3 }), 16],
      [item({ kind: 'person', l: 0.5, w: 0.35 }), 8],
    ] as const) {
      const poly = localFootprint(it);
      const [a, b] = [it.l / 2, it.w / 2];
      expect(poly).toHaveLength(sides);
      // Vertices outside the ellipse, edge midpoints on it: every edge is a tangent.
      for (const [x, z] of poly) expect((x / a) ** 2 + (z / b) ** 2).toBeGreaterThan(1);
      poly.forEach(([x1, z1], i) => {
        const [x2, z2] = poly[(i + 1) % sides];
        expect((((x1 + x2) / 2) / a) ** 2 + (((z1 + z2) / 2) / b) ** 2).toBeCloseTo(1, 9);
      });
      // Edges, not corners, touch the axis extents, so the bounding box is exactly l × w.
      expectBounds(poly, [-a, a, -b, b]);
    }
  });

  it('contains the ellipse in every direction, so no rotation can make a bell tent smaller', () => {
    const poly = localFootprint(item({ kind: 'tent', shape: 'bell', l: 4, w: 3 }));
    for (let deg = 0; deg < 360; deg += 0.5) {
      const t = (deg * Math.PI) / 180;
      const reach = Math.max(...poly.map(([x, z]) => x * Math.cos(t) + z * Math.sin(t)));
      // Support function of the ellipse x²/a² + z²/b² = 1 in direction t.
      expect(reach).toBeGreaterThanOrEqual(Math.hypot(2 * Math.cos(t), 1.5 * Math.sin(t)) - 1e-12);
    }
  });

  it('is the shouldered hexagon for a hexa tarp', () => {
    const poly = localFootprint(item({ kind: 'tarp', shape: 'hexa', l: 5.7, w: 5 }));
    const s = HEXA_SHOULDER * 5.7;
    expect(poly).toEqual([
      [2.85, 0],
      [s, 2.5],
      [-s, 2.5],
      [-2.85, 0],
      [-s, -2.5],
      [s, -2.5],
    ]);
  });

  it('winds counter-clockwise in (x, z)', () => {
    for (const shape of ['dome', 'bell'] as const) expect(area(localFootprint(item({ kind: 'tent', shape })))).toBeGreaterThan(0);
    expect(area(localFootprint(item({ kind: 'tarp', shape: 'hexa' })))).toBeGreaterThan(0);
  });
});

describe('worldFootprint', () => {
  it('translates to the item centre', () => {
    expectBounds(worldFootprint(item({ kind: 'car', l: 4.7, w: 1.8, x: 1, z: -0.5 })), [-1.35, 3.35, -1.4, 0.4]);
  });

  it('swaps extents at 90°, matching three.js rotation.y (local +X ends up at world −Z)', () => {
    const tarp = item({ kind: 'tarp', shape: 'hexa', l: 6, w: 4, rot: 90 });
    const poly = worldFootprint(tarp);
    expectBounds(poly, [-2, 2, -3, 3]);
    // The local tip (+l/2, 0) is the first vertex.
    expect(poly[0][0]).toBeCloseTo(0, 9);
    expect(poly[0][1]).toBeCloseTo(-3, 9);
  });

  it('rotates a point by θ as (x cos θ + z sin θ, −x sin θ + z cos θ)', () => {
    const poly = worldFootprint(item({ kind: 'table', l: 2, w: 0, rot: 30 }));
    const t = Math.PI / 6;
    // vertex 1 is local (+1, 0)
    expect(poly[1][0]).toBeCloseTo(Math.cos(t), 9);
    expect(poly[1][1]).toBeCloseTo(-Math.sin(t), 9);
  });

  it('grows a rectangle by the margin with square (mitred) corners', () => {
    const poly = worldFootprint(item({ kind: 'tent', l: 2, w: 1 }), 0.5);
    expect(poly).toHaveLength(4);
    expectBounds(poly, [-1.5, 1.5, -1, 1]);
    const rotated = worldFootprint(item({ kind: 'tent', l: 2, w: 1, rot: 30 }), 0.5);
    expect(area(rotated)).toBeCloseTo(3 * 2, 9);
  });

  it('moves every edge outward by exactly the margin', () => {
    for (const it of [item({ kind: 'tarp', shape: 'hexa', l: 5.7, w: 5 }), item({ kind: 'tent', shape: 'bell', l: 4, w: 3 })]) {
      const body = localFootprint(it);
      const grown = worldFootprint(it, 0.3);
      expect(grown).toHaveLength(body.length);
      body.forEach((p, i) => {
        const q = body[(i + 1) % body.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const normal: Pt = [(q[1] - p[1]) / len, (p[0] - q[0]) / len];
        for (const g of [grown[i], grown[(i + 1) % grown.length]]) {
          expect((g[0] - p[0]) * normal[0] + (g[1] - p[1]) * normal[1]).toBeCloseTo(0.3, 9);
        }
      });
    }
  });

  it('clips needle-sharp corners instead of growing a long spike', () => {
    const needle = item({ kind: 'tent', shape: 'bell', l: 30, w: 0.2 });
    const [minX, maxX] = bounds(worldFootprint(needle, 0.5));
    expect(maxX).toBeCloseTo(15.5, 9);
    expect(minX).toBeCloseTo(-15.5, 9);
  });
});

describe('overhang', () => {
  it('is 0 inside, including touching the edge', () => {
    expect(overhang(worldFootprint(item({ kind: 'tent', l: 8, w: 5 })), site)).toBe(0);
    expect(overhang(worldFootprint(item({ kind: 'tent', l: 2, w: 2, x: 3 })), site)).toBe(0);
  });

  it('measures the furthest reach past any edge', () => {
    expect(overhang(worldFootprint(item({ kind: 'tent', l: 2, w: 2, x: 3.5 })), site)).toBeCloseTo(0.5, 9);
    expect(overhang(worldFootprint(item({ kind: 'tent', l: 2, w: 2, x: -3.2, z: 2 })), site)).toBeCloseTo(0.5, 9);
    // a 2 m square turned 45° reaches √2 from its centre
    expect(overhang(worldFootprint(item({ kind: 'tent', l: 2, w: 2, z: 1.5, rot: 45 })), site)).toBeCloseTo(
      1.5 + Math.SQRT2 - 2.5,
      9,
    );
  });
});

describe('polygonsOverlap', () => {
  const square = (x: number, z: number, rot = 0) => worldFootprint(item({ kind: 'tent', l: 2, w: 2, x, z, rot }));

  it('detects plain overlap and containment', () => {
    expect(polygonsOverlap(square(0, 0), square(1, 0.5))).toBe(true);
    expect(polygonsOverlap(square(0, 0), worldFootprint(item({ kind: 'chair', l: 0.5, w: 0.5 })))).toBe(true);
  });

  it('ignores touching edges and overlaps within the tolerance', () => {
    expect(polygonsOverlap(square(0, 0), square(2, 0))).toBe(false);
    expect(polygonsOverlap(square(0, 0), square(1.995, 0))).toBe(false);
    expect(polygonsOverlap(square(0, 0), square(1.95, 0))).toBe(true);
    expect(polygonsOverlap(square(0, 0), square(1.995, 0), 0)).toBe(true);
  });

  it('separates rotated rectangles whose bounding boxes overlap', () => {
    expect(polygonsOverlap(square(0, 0, 45), square(1.9, 1.9, 45))).toBe(false);
    expect(polygonsOverlap(square(0, 0, 45), square(1.3, 1.3, 45))).toBe(true);
  });

  it('catches a rotated corner poking into a neighbour', () => {
    expect(polygonsOverlap(square(0, 0), square(2.5, 0, 45))).toBe(false);
    expect(polygonsOverlap(square(0, 0), square(2.3, 0, 45))).toBe(true);
  });
});
