/**
 * Pure 2D maths on the ground plane. A point is [x, z] in metres.
 *
 * Every local outline is wound counter-clockwise in the (x, z) plane read as ordinary maths axes
 * (positive shoelace area), so an edge's outward normal is its direction turned right: (dz, -dx).
 */
import type { Item, Pt, Site } from '../api';

/** A hexa tarp's tips sit at (±l/2, 0) and its four corners at (±HEXA_SHOULDER·l, ±w/2). */
export const HEXA_SHOULDER = 0.22;

/** Corners whose mitre would reach further than this many margins are clipped (needle-thin outlines). */
const MITRE_LIMIT = 2;

type Outline = Pick<Item, 'kind' | 'shape' | 'l' | 'w'>;

/**
 * Convex outline centred on the origin, before rotation. `l` runs along X, `w` along Z.
 *
 * Every outline contains the real shape, so the check can only err on the large side: round shapes
 * (bell tents, people) are polygons drawn around their ellipse, and a tipi — whose catalogue floors
 * are hexagons or octagons with corners reaching past the ellipse of their bounding box — is its
 * whole bounding rectangle.
 */
export function localFootprint(item: Outline): Pt[] {
  const { l, w } = item;
  switch (item.kind) {
    case 'tent':
      return item.shape === 'bell' ? ellipse(l, w, 16) : rectangle(l, w);
    case 'tarp':
      return item.shape === 'hexa' ? hexagon(l, w) : rectangle(l, w);
    case 'person':
      return ellipse(l, w, 8);
    default:
      return rectangle(l, w);
  }
}

/**
 * Outline on the ground in world coordinates, grown outward by `margin` metres.
 *
 * Rotation: looking down from +Y with +X to the right, +Z points down the screen, and a positive
 * `rot` turns the item counter-clockwise on screen: (x, z) → (x·cos θ + z·sin θ, −x·sin θ + z·cos θ).
 * That is exactly three.js `object.rotation.y = rot · π / 180` (no sign flip).
 */
export function worldFootprint(item: Item, margin = 0): Pt[] {
  const theta = (item.rot * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return offsetConvex(localFootprint(item), margin).map(([x, z]) => [
    item.x + x * cos + z * sin,
    item.z - x * sin + z * cos,
  ]);
}

/** How far (metres) the polygon reaches past the pitch rectangle [-l/2, l/2] × [-w/2, w/2]; 0 if inside. */
export function overhang(poly: Pt[], site: Pick<Site, 'l' | 'w'>): number {
  let worst = 0;
  for (const [x, z] of poly) {
    worst = Math.max(worst, Math.abs(x) - site.l / 2, Math.abs(z) - site.w / 2);
  }
  return worst;
}

/**
 * Separating-axis test for convex polygons (either winding). Polygons that only touch, or whose
 * overlap is no deeper than `tolerance` metres along some edge normal, do not count as overlapping.
 */
export function polygonsOverlap(a: Pt[], b: Pt[], tolerance = 0.01): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const axis = unit(edgeNormal(poly[i], poly[(i + 1) % poly.length]));
      if (!axis) continue;
      const [minA, maxA] = project(a, axis);
      const [minB, maxB] = project(b, axis);
      if (Math.min(maxA, maxB) - Math.max(minA, minB) <= tolerance) return false;
    }
  }
  return true;
}

function rectangle(l: number, w: number): Pt[] {
  return [
    [-l / 2, -w / 2],
    [l / 2, -w / 2],
    [l / 2, w / 2],
    [-l / 2, w / 2],
  ];
}

/**
 * Polygon circumscribing the ellipse: every edge touches it, every vertex lies outside it.
 * It is the regular polygon around the unit circle (vertex radius 1 / cos(π/n)) stretched to l × w;
 * stretching keeps tangency. Vertices sit half a step off the axes, so with `sides` a multiple of 4
 * the edges — not corners — touch ±l/2 and ±w/2 and the outline's bounding box is exactly l × w.
 */
function ellipse(l: number, w: number, sides: number): Pt[] {
  const grow = 1 / Math.cos(Math.PI / sides);
  return Array.from({ length: sides }, (_, k): Pt => {
    const a = (Math.PI * (2 * k + 1)) / sides;
    return [(l / 2) * grow * Math.cos(a), (w / 2) * grow * Math.sin(a)];
  });
}

function hexagon(l: number, w: number): Pt[] {
  const s = HEXA_SHOULDER * l;
  return [
    [l / 2, 0],
    [s, w / 2],
    [-s, w / 2],
    [-l / 2, 0],
    [-s, -w / 2],
    [s, -w / 2],
  ];
}

/**
 * Moves every edge of a counter-clockwise convex polygon outward by `margin` and joins neighbouring
 * edges with mitred corners. A corner too sharp for MITRE_LIMIT is cut square at `margin` from the
 * original vertex instead, which still contains everything within `margin` of the polygon.
 */
function offsetConvex(poly: Pt[], margin: number): Pt[] {
  if (margin <= 0) return poly;
  const out: Pt[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i + n - 1) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const d1 = unit(sub(cur, prev));
    const d2 = unit(sub(next, cur));
    if (!d1 || !d2) continue;
    const n1: Pt = [d1[1], -d1[0]];
    const n2: Pt = [d2[1], -d2[0]];
    const cosTurn = dot(n1, n2);
    // Mitre length is margin·√(2 / (1 + cos)); keep it when that is within the limit.
    if (1 + cosTurn >= 2 / MITRE_LIMIT ** 2) {
      const k = margin / (1 + cosTurn);
      out.push([cur[0] + k * (n1[0] + n2[0]), cur[1] + k * (n1[1] + n2[1])]);
    } else {
      const s = margin * Math.tan(Math.acos(cosTurn) / 4);
      out.push([cur[0] + margin * n1[0] + s * d1[0], cur[1] + margin * n1[1] + s * d1[1]]);
      out.push([cur[0] + margin * n2[0] - s * d2[0], cur[1] + margin * n2[1] - s * d2[1]]);
    }
  }
  return out;
}

function project(poly: Pt[], axis: Pt): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of poly) {
    const d = dot(p, axis);
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return [min, max];
}

function edgeNormal(p: Pt, q: Pt): Pt {
  return [q[1] - p[1], p[0] - q[0]];
}

function sub(a: Pt, b: Pt): Pt {
  return [a[0] - b[0], a[1] - b[1]];
}

function dot(a: Pt, b: Pt): number {
  return a[0] * b[0] + a[1] * b[1];
}

/** Unit vector, or null for a zero-length one. */
function unit(v: Pt): Pt | null {
  const len = Math.hypot(v[0], v[1]);
  return len > 1e-12 ? [v[0] / len, v[1] / len] : null;
}
