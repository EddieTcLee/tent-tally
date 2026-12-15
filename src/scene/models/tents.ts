/** Tent models. Each fills its l × w × h box: length along X, width along Z, standing on y = 0. */
import * as THREE from 'three';
import type { Item, TentShape } from '../../api';
import { POLE_COLOR, fabric, matte, shade } from './materials';
import { PartList } from './parts';
import {
  type ArchLoft,
  type SurfaceFn,
  archRing,
  archSurface,
  archVAtHeight,
  conicalSurface,
  fan,
  rod,
  smoothstep,
  superEllipse,
  surfacePatch,
  surfaceTube,
} from './surface';

const POLE_RADIUS = 0.012;
/** Doors and skirts sit this far outside the shell so they never z-fight with it. */
const PANEL_OFFSET = 0.004;

interface TentMaterials {
  fabric: THREE.Material;
  skirt: THREE.Material;
  door: THREE.Material;
  pole: THREE.Material;
}

export function buildTent(item: Item): THREE.Group {
  const parts = new PartList();
  const mats: TentMaterials = {
    fabric: fabric(item.color),
    skirt: fabric(shade(item.color, 0.5)),
    door: fabric(shade(item.color, 0.72)),
    pole: matte(POLE_COLOR, 0.6),
  };
  const shape = item.shape as TentShape;
  if (shape === 'bell') bellTent(item, parts, mats);
  else if (shape === 'tipi') tipiTent(item, parts, mats);
  else archTent(item, ARCH_TENTS[shape] ?? ARCH_TENTS.dome, parts, mats);
  return parts.toGroup();
}

function skirtHeight(h: number): number {
  return Math.min(0.14, 0.08 * h);
}

// ---------------------------------------------------------------------------------------------
// Arch-lofted tents: dome, tunnel, two-room, cabin
// ---------------------------------------------------------------------------------------------

type Door =
  /** On the flat end wall at u = 0 or 1, scaled down from the wall's outline. */
  | { at: 'end'; u: 0 | 1; scaleZ: number; scaleY: number }
  /** A panel on the shell itself. */
  | { at: 'shell'; u: [number, number]; v: [number, number] };

interface ArchTentSpec {
  loft(L: number, W: number, H: number): ArchLoft;
  /** Ends that don't taper to a point are closed with flat walls. */
  endWalls: boolean;
  /** u positions of hoop poles. */
  hoops: number[];
  /** Two crossed poles reaching ±this far from the middle in u (dome). */
  crossPoles?: number;
  doors: Door[];
}

const ARCH_TENTS: Record<'dome' | 'tunnel' | 'tworoom' | 'cabin', ArchTentSpec> = {
  dome: {
    loft: (L, W, H) => ({
      halfLength: L,
      halfWidth: (u) => W * superEllipse(2 * u - 1, 3),
      height: (u) => H * superEllipse(2 * u - 1, 2),
      squareness: 2.2,
    }),
    endWalls: false,
    hoops: [],
    crossPoles: 0.36,
    doors: [{ at: 'shell', u: [0.38, 0.62], v: [0.6, 0.94] }],
  },
  tunnel: {
    loft: (L, W, H) => ({
      halfLength: L,
      halfWidth: () => W,
      height: (u) => H * (0.42 + 0.58 * superEllipse(2 * u - 1, 2.4)),
      squareness: 2.2,
    }),
    endWalls: true,
    hoops: [0.2, 0.5, 0.8],
    doors: [{ at: 'end', u: 1, scaleZ: 0.4, scaleY: 0.8 }],
  },
  tworoom: {
    // Bedroom towards -X, taller living area towards +X.
    loft: (L, W, H) => {
      const living = (u: number) => smoothstep(0.35, 0.6, u);
      const ends = (u: number) => 1 - 0.4 * smoothstep(0.8, 1, u) - 0.3 * (1 - smoothstep(0, 0.2, u));
      return {
        halfLength: L,
        halfWidth: (u) => W * (0.93 + 0.07 * living(u)),
        height: (u) => H * (0.74 + 0.26 * living(u)) * ends(u),
        squareness: 2.6,
      };
    },
    endWalls: true,
    hoops: [0.08, 0.4, 0.7, 0.93],
    doors: [
      { at: 'end', u: 1, scaleZ: 0.45, scaleY: 0.8 },
      { at: 'shell', u: [0.6, 0.78], v: [0.62, 0.95] },
    ],
  },
  cabin: {
    loft: (L, W, H) => ({ halfLength: L, halfWidth: () => W, height: () => H, squareness: 5 }),
    endWalls: true,
    hoops: [0.03, 0.5, 0.97],
    doors: [{ at: 'end', u: 1, scaleZ: 0.42, scaleY: 0.78 }],
  },
};

const ARCH_NU = 28;
const ARCH_NV = 16;

function archTent(item: Item, spec: ArchTentSpec, parts: PartList, mats: TentMaterials): void {
  const loft = spec.loft(item.l / 2, item.w / 2, item.h);
  const fn = archSurface(loft);
  parts.add(mats.fabric, surfacePatch(fn, { u: [0, 1], v: [0, 1], nu: ARCH_NU, nv: ARCH_NV }));

  if (spec.endWalls) {
    for (const u of [0, 1]) {
      const x = (2 * u - 1) * loft.halfLength;
      parts.add(mats.fabric, fan(new THREE.Vector3(x, 0, 0), archRing(fn, u, ARCH_NV), new THREE.Vector3(2 * u - 1, 0, 0)));
    }
  }

  const skirtH = skirtHeight(item.h);
  const skirtV = (u: number) => archVAtHeight(loft, u, skirtH);
  for (const v of [(u: number) => [0, skirtV(u)] as const, (u: number) => [1 - skirtV(u), 1] as const]) {
    parts.add(mats.skirt, surfacePatch(fn, { u: [0, 1], v, nu: ARCH_NU, nv: 2, offset: PANEL_OFFSET }));
  }

  for (const u of spec.hoops) {
    parts.add(mats.pole, surfaceTube(fn, (t) => [u, t], POLE_RADIUS));
  }
  if (spec.crossPoles !== undefined) {
    const k = spec.crossPoles;
    parts.add(mats.pole, surfaceTube(fn, (t) => [0.5 + k * (2 * t - 1), t], POLE_RADIUS));
    parts.add(mats.pole, surfaceTube(fn, (t) => [0.5 - k * (2 * t - 1), t], POLE_RADIUS));
  }

  for (const door of spec.doors) parts.add(mats.door, doorGeometry(fn, loft, door));
}

function doorGeometry(fn: SurfaceFn, loft: ArchLoft, door: Door): THREE.BufferGeometry {
  if (door.at === 'shell') {
    return surfacePatch(fn, { u: door.u, v: door.v, nu: 6, nv: 8, offset: PANEL_OFFSET });
  }
  const sign = door.u === 1 ? 1 : -1;
  const x = sign * (loft.halfLength + PANEL_OFFSET);
  const ring = archRing(fn, door.u, ARCH_NV).map((p) => p.set(x, p.y * door.scaleY, p.z * door.scaleZ));
  return fan(new THREE.Vector3(x, 0, 0), ring, new THREE.Vector3(sign, 0, 0));
}

// ---------------------------------------------------------------------------------------------
// Tents over a closed base outline: bell (round), tipi (rectangular)
// ---------------------------------------------------------------------------------------------

/** Round (elliptical) plan, short vertical wall, cone up to a point. */
function bellTent(item: Item, parts: PartList, mats: TentMaterials): void {
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  const wallH = 0.24 * H;
  const wallV = 0.25; // v at the top of the wall; the shell's nv = 8 puts a row exactly there
  const fn = conicalSurface(
    (u) => [L * Math.cos(2 * Math.PI * u), W * Math.sin(2 * Math.PI * u)],
    (v) => {
      if (v <= wallV) return [1, (v / wallV) * wallH];
      const t = (v - wallV) / (1 - wallV);
      return [1 - t, wallH + t * (H - wallH)];
    },
  );
  parts.add(mats.fabric, surfacePatch(fn, { u: [0, 1], v: [0, 1], nu: 32, nv: 8 }));

  const skirtV = wallV * Math.min(1, skirtHeight(H) / wallH);
  parts.add(mats.skirt, surfacePatch(fn, { u: [0, 1], v: [0, skirtV], nu: 32, nv: 1, offset: PANEL_OFFSET }));
  parts.add(mats.door, surfacePatch(fn, { u: [-0.06, 0.06], v: [skirtV, 0.6], nu: 4, nv: 6, offset: PANEL_OFFSET }));
  // Seam where the wall meets the roof.
  parts.add(mats.pole, surfaceTube(fn, (t) => [t, wallV], 0.008, 48));
}

/**
 * Pyramid on the full l × w rectangle — the same outline the fit check uses for a tipi — with its
 * four corner poles crossing above the canvas apex.
 */
function tipiTent(item: Item, parts: PartList, mats: TentMaterials): void {
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  const apexH = 0.86 * H;
  const corners: [number, number][] = [
    [L, W],
    [-L, W],
    [-L, -W],
    [L, -W],
  ];
  // The base outline, counter-clockwise from the middle of the +X side (u = 0, where the door is),
  // through each corner and side midpoint, so every corner falls on a u = k/8 grid line.
  const outline: [number, number][] = [[L, 0], corners[0], [0, W], corners[1], [-L, 0], corners[2], [0, -W], corners[3]];
  const fn = conicalSurface(
    (u) => {
      const k = u * 8;
      const i = Math.min(7, Math.floor(k));
      const t = k - i;
      const [a, b] = [outline[i], outline[(i + 1) % 8]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    },
    (v) => [1 - v, v * apexH],
  );
  parts.add(mats.fabric, surfacePatch(fn, { u: [0, 1], v: [0, 1], nu: 16, nv: 6 }));

  const skirtV = skirtHeight(H) / apexH;
  parts.add(mats.skirt, surfacePatch(fn, { u: [0, 1], v: [0, skirtV], nu: 16, nv: 1, offset: PANEL_OFFSET }));
  parts.add(mats.door, surfacePatch(fn, { u: [-0.035, 0.035], v: [skirtV, 0.42], nu: 2, nv: 4, offset: PANEL_OFFSET }));

  // Each pole runs from just inside a base corner through the apex up to (almost) the full height;
  // its ends stop a radius short so the slanted end caps stay inside the box.
  const r = 0.018;
  const along = (y: number) => 1 - y / apexH; // scale of the corner on the corner–apex line at height y
  for (const [x, z] of corners) {
    const foot = new THREE.Vector3(x * along(r), r, z * along(r));
    const top = new THREE.Vector3(x * along(H - r), H - r, z * along(H - r));
    parts.add(mats.pole, rod(foot, top, r));
  }
}
