/**
 * Flat geometry for outlines on the ground, and point-to-outline distance for picking.
 * Polygons are convex, in world [x, z], either winding (they come from worldFootprint).
 * WebGL lines are always one pixel wide, so outlines are built as thin triangle ribbons.
 */
import * as THREE from 'three';
import type { Pt } from '../api';

/** Mitres longer than this many half-widths are clipped (very sharp corners). */
const MITRE_LIMIT = 3;

/** Filled polygon lying at height y. */
export function polygonFill(poly: readonly Pt[], y: number): THREE.BufferGeometry {
  const positions = poly.flatMap(([x, z]) => [x, y, z]);
  const index: number[] = [];
  for (let k = 1; k < poly.length - 1; k++) index.push(0, k, k + 1);
  return flatGeometry(positions, index);
}

/** Closed band of the given width centred on the polygon's outline. */
export function outlineRibbon(poly: readonly Pt[], width: number, y: number): THREE.BufferGeometry {
  const n = poly.length;
  const orientation = signedArea(poly) >= 0 ? 1 : -1;
  const positions: number[] = [];
  for (let i = 0; i < n; i++) {
    const [ox, oz] = mitre(poly, i, width / 2, orientation);
    const [x, z] = poly[i];
    positions.push(x - ox, y, z - oz, x + ox, y, z + oz);
  }
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = 2 * i;
    const b = 2 * ((i + 1) % n);
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return flatGeometry(positions, index);
}

/** Dashes of the given width along the polygon's outline; the pattern runs on across corners. */
export function dashedRibbon(poly: readonly Pt[], width: number, dash: number, gap: number, y: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const period = dash + gap;
  let phase = 0; // distance travelled along the outline so far
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[(i + 1) % poly.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-9) continue;
    const [dx, dz] = [(x1 - x0) / len, (z1 - z0) / len];
    const [nx, nz] = [(-dz * width) / 2, (dx * width) / 2];
    // Dashes sit at multiples of `period` along the whole outline; this is the last one starting
    // at or before this edge, in edge-local distance (≤ 0: it may carry over from the previous edge).
    let start = Math.floor(phase / period) * period - phase;
    for (; start < len; start += period) {
      const s0 = Math.max(0, start);
      const s1 = Math.min(len, start + dash);
      if (s1 <= s0) continue;
      const base = positions.length / 3;
      for (const s of [s0, s1]) {
        const [px, pz] = [x0 + dx * s, z0 + dz * s];
        positions.push(px - nx, y, pz - nz, px + nx, y, pz + nz);
      }
      index.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    }
    phase += len;
  }
  return flatGeometry(positions, index);
}

/** Distance from p to the polygon (0 inside). */
export function distanceToPolygon(p: Pt, poly: readonly Pt[]): number {
  let inside = true;
  let sign = 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (cross !== 0) {
      if (sign === 0) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign) inside = false;
    }
    best = Math.min(best, distanceToSegment(p, a, b));
  }
  return inside ? 0 : best;
}

export function polygonArea(poly: readonly Pt[]): number {
  return Math.abs(signedArea(poly));
}

/** Offset of vertex i that moves both adjoining edges outward by `d`; orientation = sign of the area. */
function mitre(poly: readonly Pt[], i: number, d: number, orientation: number): Pt {
  const n = poly.length;
  const n1 = edgeOutwardNormal(poly[(i + n - 1) % n], poly[i], orientation);
  const n2 = edgeOutwardNormal(poly[i], poly[(i + 1) % n], orientation);
  const k = d / Math.max(1 + n1[0] * n2[0] + n1[1] * n2[1], 2 / MITRE_LIMIT ** 2);
  return [k * (n1[0] + n2[0]), k * (n1[1] + n2[1])];
}

function edgeOutwardNormal(a: Pt, b: Pt, orientation: number): Pt {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(orientation * (b[1] - a[1])) / len, (orientation * (a[0] - b[0])) / len];
}

function signedArea(poly: readonly Pt[]): number {
  let twice = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[(i + 1) % poly.length];
    twice += x0 * z1 - x1 * z0;
  }
  return twice / 2;
}

function distanceToSegment(p: Pt, a: Pt, b: Pt): number {
  const [abx, abz] = [b[0] - a[0], b[1] - a[1]];
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * abx + (p[1] - a[1]) * abz) / lenSq)) : 0;
  return Math.hypot(p[0] - a[0] - t * abx, p[1] - a[1] - t * abz);
}

function flatGeometry(positions: number[], index: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}
