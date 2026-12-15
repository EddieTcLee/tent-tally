/**
 * Parametric surfaces for fabric shapes. A surface maps (u, v) ∈ [0, 1]² to a point in item-local
 * space (l along X, w along Z, y up); tents and tarps are built as patches of such surfaces so that
 * shells, skirts, doors and poles all lie on the same shape.
 */
import * as THREE from 'three';

export type SurfaceFn = (u: number, v: number, out: THREE.Vector3) => THREE.Vector3;

/** A v-range, constant or depending on u. */
type VRange = readonly [number, number] | ((u: number) => readonly [number, number]);

export interface PatchOptions {
  u: readonly [number, number];
  v: VRange;
  nu: number;
  nv: number;
  /** Pushes the patch this far along the outward normal (doors, skirts lying on a shell). */
  offset?: number;
}

/** Grid mesh over part of a surface, wound so its normals face outward. */
export function surfacePatch(fn: SurfaceFn, opts: PatchOptions): THREE.BufferGeometry {
  const { nu, nv, offset = 0 } = opts;
  const positions: number[] = [];
  const uvs: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= nu; i++) {
    const u = lerp(opts.u[0], opts.u[1], i / nu);
    const [v0, v1] = typeof opts.v === 'function' ? opts.v(u) : opts.v;
    for (let j = 0; j <= nv; j++) {
      const v = lerp(v0, v1, j / nv);
      fn(u, v, p);
      if (offset) p.addScaledVector(outwardNormal(fn, u, v, n), offset);
      positions.push(p.x, p.y, p.z);
      uvs.push(i / nu, j / nv);
    }
  }
  // Triangle (u, v) → (u+, v) → (u, v+) faces along ∂u × ∂v; flip it where that points inward.
  // Outward normals matter beyond lighting: shadow normal-bias pushes along them.
  const uMid = (opts.u[0] + opts.u[1]) / 2;
  const vRange = typeof opts.v === 'function' ? opts.v(uMid) : opts.v;
  const vMid = (vRange[0] + vRange[1]) / 2;
  const alongUV = parametricNormal(fn, uMid, vMid, n).dot(fn(uMid, vMid, p)) >= 0;
  const index: number[] = [];
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j;
      const b = a + nv + 1;
      if (alongUV) index.push(a, b, a + 1, b, b + 1, a + 1);
      else index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return indexedGeometry(positions, uvs, index);
}

/**
 * Tube of `radius` centred on a path over the surface: half of it shows, like a pole in its sleeve,
 * and it adds only a radius to the shape's extent.
 */
export function surfaceTube(
  fn: SurfaceFn,
  path: (t: number) => readonly [number, number],
  radius: number,
  segments = 24,
): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  for (let k = 0; k <= segments; k++) {
    const [u, v] = path(k / segments);
    const p = fn(u, v, new THREE.Vector3());
    // Keep the tube's ends above the ground rather than sinking a radius into it.
    p.y = Math.max(p.y, radius);
    points.push(p);
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, radius, 5, false);
}

/** Flat fan from `centre` to a ring of points (end walls of arch-shaped tents), facing `facing`. */
export function fan(centre: THREE.Vector3, ring: readonly THREE.Vector3[], facing: THREE.Vector3): THREE.BufferGeometry {
  const positions = [centre.x, centre.y, centre.z, ...ring.flatMap((p) => [p.x, p.y, p.z])];
  const uvs = new Array<number>((ring.length + 1) * 2).fill(0);
  const normal = new THREE.Vector3();
  const [e1, e2] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let k = 0; k < ring.length - 1; k++) {
    normal.add(e1.subVectors(ring[k], centre).cross(e2.subVectors(ring[k + 1], centre)));
  }
  const forward = normal.dot(facing) >= 0;
  const index: number[] = [];
  for (let k = 1; k < ring.length; k++) index.push(...(forward ? [0, k, k + 1] : [0, k + 1, k]));
  return indexedGeometry(positions, uvs, index);
}

/** Cylinder of `radius` from a to b. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 6): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const geometry = new THREE.CylinderGeometry(radius, radius, dir.length(), sides, 1, false);
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const centre = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  return geometry.applyMatrix4(new THREE.Matrix4().compose(centre, rotation, new THREE.Vector3(1, 1, 1)));
}

/** Unit normal at (u, v) facing away from the item's ground centre. */
export function outwardNormal(fn: SurfaceFn, u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  parametricNormal(fn, u, v, out).normalize();
  return out.dot(fn(u, v, new THREE.Vector3())) < 0 ? out.negate() : out;
}

/**
 * ∂u × ∂v at (u, v) by central differences (not normalised). At degenerate points (a cone's apex,
 * a dome's pinched end) it samples slightly towards the middle of the surface instead.
 */
function parametricNormal(fn: SurfaceFn, u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  const e = 1e-3;
  const [pu0, pu1, pv0, pv1] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let attempt = 0; attempt < 4; attempt++) {
    fn(u - e, v, pu0);
    fn(u + e, v, pu1);
    fn(u, v - e, pv0);
    fn(u, v + e, pv1);
    out.crossVectors(pu1.sub(pu0), pv1.sub(pv0));
    if (out.lengthSq() > 1e-16) return out;
    u += (0.5 - u) * 0.02;
    v += (0.5 - v) * 0.02;
  }
  return out.set(0, 1, 0);
}

// ---------------------------------------------------------------------------------------------
// Surface families
// ---------------------------------------------------------------------------------------------

export interface ArchLoft {
  /** Half of the item length; u runs from x = -halfLength to +halfLength. */
  halfLength: number;
  halfWidth(u: number): number;
  height(u: number): number;
  /** Superellipse exponent of the cross-section: 2 = half ellipse, larger = boxier. */
  squareness: number;
}

/**
 * A tunnel-like shell: at every u a superellipse arch spans z = -halfWidth … +halfWidth (v = 0 … 1)
 * and peaks at `height` for v = 0.5.
 */
export function archSurface(loft: ArchLoft): SurfaceFn {
  const e = 2 / loft.squareness;
  return (u, v, out) => {
    const a = Math.PI * clamp01(v);
    const c = Math.cos(a);
    return out.set(
      (2 * u - 1) * loft.halfLength,
      loft.height(u) * Math.pow(Math.sin(a), e),
      -loft.halfWidth(u) * Math.sign(c) * Math.pow(Math.abs(c), e),
    );
  };
}

/** v at which an arch section of the given height reaches `y` (first half of the arch). */
export function archVAtHeight(loft: ArchLoft, u: number, y: number): number {
  const ht = loft.height(u);
  if (ht <= y) return 0.5;
  return Math.asin(Math.pow(y / ht, loft.squareness / 2)) / Math.PI;
}

/** The arch ring at u, sampled at `nv + 1` points. */
export function archRing(fn: SurfaceFn, u: number, nv: number): THREE.Vector3[] {
  return Array.from({ length: nv + 1 }, (_, j) => fn(u, j / nv, new THREE.Vector3()));
}

/**
 * A shape over a closed base outline: `base(u)` is a point of the outline (u wraps around once),
 * `profile(v)` gives [scale of that outline, height]. Bell tents and tipis.
 */
export function conicalSurface(
  base: (u: number) => readonly [number, number],
  profile: (v: number) => readonly [number, number],
): SurfaceFn {
  return (u, v, out) => {
    const [bx, bz] = base(u - Math.floor(u));
    const [r, y] = profile(clamp01(v));
    return out.set(bx * r, y, bz * r);
  };
}

// ---------------------------------------------------------------------------------------------
// Small maths helpers shared by the model builders
// ---------------------------------------------------------------------------------------------

/** Superellipse half-chord: 1 at x = 0, 0 at |x| = 1. */
export function superEllipse(x: number, m: number): number {
  const ax = Math.min(1, Math.abs(x));
  return Math.pow(1 - Math.pow(ax, m), 1 / m);
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function indexedGeometry(positions: number[], uvs: number[], index: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
