import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Pt } from '../../src/api';
import { dashedRibbon, distanceToPolygon, outlineRibbon, polygonArea, polygonFill } from '../../src/scene/footprints';

const SQUARE_CCW: Pt[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const SQUARE_CW = [...SQUARE_CCW].reverse();

/** Nearest and farthest vertex from the centre, measured square-wise (Chebyshev). */
function xzExtent(g: THREE.BufferGeometry): { min: number; max: number } {
  const pos = g.getAttribute('position');
  const radii: number[] = [];
  for (let i = 0; i < pos.count; i++) radii.push(Math.max(Math.abs(pos.getX(i)), Math.abs(pos.getZ(i))));
  return { min: Math.min(...radii), max: Math.max(...radii) };
}

describe('footprint geometry', () => {
  it.each([
    ['counter-clockwise', SQUARE_CCW],
    ['clockwise', SQUARE_CW],
  ])('centres the outline band on a %s outline', (_, poly) => {
    const g = outlineRibbon(poly, 0.1, 0.01);
    const { min, max } = xzExtent(g);
    expect(min).toBeCloseTo(0.95, 6);
    expect(max).toBeCloseTo(1.05, 6);
    expect(g.getIndex()!.count).toBe(4 * 6);
  });

  it('lays everything at the requested height', () => {
    for (const g of [polygonFill(SQUARE_CCW, 0.02), outlineRibbon(SQUARE_CCW, 0.1, 0.02), dashedRibbon(SQUARE_CCW, 0.05, 0.3, 0.2, 0.02)]) {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeCloseTo(0.02, 6);
    }
  });

  it('dashes cover dash / (dash + gap) of the outline', () => {
    const g = dashedRibbon(SQUARE_CCW, 0.05, 0.3, 0.2, 0);
    const pos = g.getAttribute('position');
    let covered = 0;
    // Each dash is 4 vertices: two pairs across the band at its start and end.
    for (let i = 0; i < pos.count; i += 4) {
      covered += Math.hypot(pos.getX(i + 2) - pos.getX(i), pos.getZ(i + 2) - pos.getZ(i));
    }
    expect(covered).toBeCloseTo((8 * 0.3) / 0.5, 6);
  });

  it('measures distance to an outline of either winding', () => {
    for (const poly of [SQUARE_CCW, SQUARE_CW]) {
      expect(distanceToPolygon([0.2, -0.5], poly)).toBe(0);
      expect(distanceToPolygon([1.5, 0], poly)).toBeCloseTo(0.5, 9);
      expect(distanceToPolygon([2, 2], poly)).toBeCloseTo(Math.SQRT2, 9);
    }
    expect(polygonArea(SQUARE_CW)).toBe(4);
  });
});
