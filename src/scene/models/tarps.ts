/**
 * Tarp models: a sagging, see-through sheet on poles. The highest points are the tops of the two
 * main poles, so the model's height is the pole height.
 */
import * as THREE from 'three';
import type { Item } from '../../api';
import { HEXA_SHOULDER } from '../../core/geometry2d';
import { POLE_COLOR, canopy, matte } from './materials';
import { PartList } from './parts';
import { type SurfaceFn, lerp, rod, surfacePatch } from './surface';

const POLE_RADIUS = 0.018;
const LINE_RADIUS = 0.005;
/** Corner height as a share of the main pole height. */
const HEXA_CORNER = 0.42;
const RECT_CORNER = 0.64;
/** How far the middle of the ridge and of the sheet sag, as a share of the height. */
const RIDGE_SAG = 0.05;
const SHEET_SAG = 0.035;

export function buildTarp(item: Item): THREE.Group {
  const parts = new PartList();
  const fabric = canopy(item.color);
  const pole = matte(POLE_COLOR, 0.6);
  if (item.shape === 'hexa') hexaTarp(item, parts, fabric, pole);
  else rectTarp(item, parts, fabric, pole);
  const group = parts.toGroup();
  // Draw the sheet after the ground overlays beneath it.
  for (const mesh of group.children) if ((mesh as THREE.Mesh).material === fabric) mesh.renderOrder = 2;
  return group;
}

/**
 * Sheet height at a (−1 … 1 along X) and |b| (0 at the ridge … 1 at the side edge), given the
 * edge height along X. The ridge and the middle of the sheet sag a little; tips stay put.
 */
function sheetHeight(H: number, edge: number, a: number, b: number): number {
  const slack = 1 - a * a;
  const ridge = H * (1 - RIDGE_SAG * slack);
  return lerp(ridge, edge, b) - H * SHEET_SAG * Math.sin(Math.PI * b) * slack;
}

/** Tips (±l/2, 0) on the main poles, four low corners at (±HEXA_SHOULDER·l, ±w/2). */
function hexaTarp(item: Item, parts: PartList, fabric: THREE.Material, pole: THREE.Material): void {
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  const s = (HEXA_SHOULDER * item.l) / L; // shoulder position in a (−1 … 1)
  const cornerH = HEXA_CORNER * H;

  // u is spread so that grid columns fall exactly on the shoulders: 4 columns per tip, 6 between.
  const aOf = (u: number) => {
    const k = u * 14;
    if (k <= 4) return lerp(-1, -s, k / 4);
    if (k <= 10) return lerp(-s, s, (k - 4) / 6);
    return lerp(s, 1, (k - 10) / 4);
  };
  const halfWidth = (a: number) => (Math.abs(a) <= s ? W : (W * (1 - Math.abs(a))) / (1 - s));
  const edgeHeight = (a: number) =>
    Math.abs(a) <= s ? cornerH : lerp(cornerH, H, (Math.abs(a) - s) / (1 - s));

  const fn: SurfaceFn = (u, v, out) => {
    const a = aOf(u);
    const b = 2 * v - 1;
    return out.set(a * L, sheetHeight(H, edgeHeight(a), a, Math.abs(b)), b * halfWidth(a));
  };
  parts.add(fabric, surfacePatch(fn, { u: [0, 1], v: [0, 1], nu: 14, nv: 8 }));

  for (const sx of [-1, 1]) {
    const x = sx * (L - POLE_RADIUS);
    parts.add(pole, rod(new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, H, 0), POLE_RADIUS));
    // Guy line from each corner straight down to its peg.
    for (const sz of [-1, 1]) {
      const x = sx * s * L;
      const z = sz * (W - LINE_RADIUS);
      parts.add(pole, rod(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, cornerH, z), LINE_RADIUS, 4));
    }
  }
}

/** Ridge along X between two main poles; four shorter poles hold the corners. */
function rectTarp(item: Item, parts: PartList, fabric: THREE.Material, pole: THREE.Material): void {
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  const cornerH = RECT_CORNER * H;

  const fn: SurfaceFn = (u, v, out) => {
    const a = 2 * u - 1;
    const b = 2 * v - 1;
    const edge = cornerH - H * RIDGE_SAG * (1 - a * a);
    return out.set(a * L, sheetHeight(H, edge, a, Math.abs(b)), b * W);
  };
  parts.add(fabric, surfacePatch(fn, { u: [0, 1], v: [0, 1], nu: 12, nv: 8 }));

  for (const sx of [-1, 1]) {
    const x = sx * (L - POLE_RADIUS);
    parts.add(pole, rod(new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, H, 0), POLE_RADIUS));
    for (const sz of [-1, 1]) {
      const z = sz * (W - POLE_RADIUS);
      parts.add(pole, rod(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, cornerH, z), POLE_RADIUS));
    }
  }
}
