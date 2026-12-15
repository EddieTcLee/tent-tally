/** Table, camp chair and a person for scale. Fronts face +X. */
import * as THREE from 'three';
import type { Item } from '../../api';
import { DENIM_COLOR, POLE_COLOR, SKIN_COLOR, TYRE_COLOR, matte } from './materials';
import { PartList } from './parts';
import { rod } from './surface';

export function buildTable(item: Item): THREE.Group {
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  const parts = new PartList();
  const topMat = matte(item.color, 0.8);
  const frame = matte(POLE_COLOR, 0.6);

  const thickness = Math.min(0.03, 0.1 * H);
  parts.add(topMat, box(-L, L, H - thickness, H, -W, W));
  const legR = 0.016;
  const lx = Math.max(L - 0.08, L * 0.6);
  const lz = Math.max(W - 0.06, W * 0.6);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.add(frame, rod(new THREE.Vector3(sx * lx, 0, sz * lz), new THREE.Vector3(sx * lx, H - thickness, sz * lz), legR));
    }
  }
  return parts.toGroup();
}

/** Folding camp chair: sling seat and reclined back (towards -X), armrests, four legs. */
export function buildChair(item: Item): THREE.Group {
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  const parts = new PartList();
  const sling = matte(item.color, 0.95);
  const frame = matte(POLE_COLOR, 0.6);

  const seatY = 0.48 * H;
  const armY = 0.66 * H;
  const r = Math.min(0.012, 0.05 * W);
  const slingW = W - 2 * r;

  parts.add(sling, box(-0.6 * L, 0.8 * L, seatY - 0.02, seatY, -slingW, slingW));
  // Backrest: a thin panel leaning from the back of the seat to the top of the box.
  const back = new THREE.Vector3(-0.6 * L, seatY, 0);
  const top = new THREE.Vector3(-L, H, 0);
  const lean = new THREE.Vector3().subVectors(top, back);
  const panel = new THREE.BoxGeometry(0.02, lean.length(), 2 * slingW);
  panel.rotateZ(Math.atan2(-lean.x, lean.y));
  panel.translate((back.x + top.x) / 2 + 0.01, (back.y + top.y) / 2, 0);
  parts.add(sling, panel);

  for (const sz of [-1, 1]) {
    const z = sz * (W - r);
    parts.add(frame, box(-0.6 * L, 0.85 * L, armY - 0.02, armY, z - r, z + r));
    parts.add(frame, rod(new THREE.Vector3(L - r, 0, z), new THREE.Vector3(L - r, armY, z), r));
    parts.add(frame, rod(new THREE.Vector3(-0.6 * L, 0, z), new THREE.Vector3(-0.6 * L, armY, z), r));
  }
  return parts.toGroup();
}

/**
 * A standing figure facing +X. The shoulders lie along the longer of l and w, so a preset entered
 * either way round still looks like a person.
 */
export function buildPerson(item: Item): THREE.Group {
  const across = Math.max(item.l, item.w); // shoulder width
  const depth = Math.min(item.l, item.w);
  const H = item.h;
  const parts = new PartList();
  const shirt = matte(item.color, 0.9);
  const trousers = matte(DENIM_COLOR, 0.9);
  const skin = matte(SKIN_COLOR, 0.8);
  const shoes = matte(TYRE_COLOR, 0.8);

  const S = across / 2;
  const D = depth / 2;
  const hipY = 0.47 * H;
  const legR = Math.min(0.28 * S, 0.45 * D);
  for (const sz of [-1, 1]) {
    const z = sz * 0.3 * S;
    parts.add(trousers, rod(new THREE.Vector3(-0.2 * D, 0.04 * H, z), new THREE.Vector3(-0.2 * D, hipY, z), legR, 8));
    parts.add(shoes, box(-0.4 * D, D, 0, 0.045 * H, z - legR, z + legR));
    // Arms hang at the sides; their outer edge is the shoulder width.
    const armR = 0.16 * S;
    const az = sz * (S - armR);
    parts.add(shirt, rod(new THREE.Vector3(-0.2 * D, 0.5 * H, az), new THREE.Vector3(-0.2 * D, 0.8 * H, az), armR, 8));
  }
  // Torso: an elliptical cylinder, a little wider at the shoulders.
  const torso = new THREE.CylinderGeometry(0.5, 0.44, 0.37 * H, 12);
  torso.scale(1.3 * D, 1, 1.36 * S);
  torso.translate(-0.35 * D, 0.45 * H + 0.185 * H, 0);
  parts.add(shirt, torso);

  const headR = Math.min(0.065 * H, 0.45 * S, D);
  const head = new THREE.IcosahedronGeometry(headR, 1);
  head.translate(-0.25 * D, H - headR, 0);
  parts.add(skin, head);
  parts.add(skin, rod(new THREE.Vector3(-0.25 * D, 0.81 * H, 0), new THREE.Vector3(-0.25 * D, H - headR, 0), headR * 0.45, 8));

  const group = parts.toGroup();
  if (item.l > item.w) for (const mesh of group.children) (mesh as THREE.Mesh).geometry.rotateY(Math.PI / 2);
  return group;
}

function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}
