import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Item, ItemKind, ItemShape } from '../../src/api';
import { worldFootprint } from '../../src/core/geometry2d';
import { buildModel, placeItem } from '../../src/scene/models';

const MM = 0.001;

const CASES: [ItemKind, ItemShape, number, number, number][] = [
  ['tent', 'dome', 2.7, 2.7, 1.7],
  ['tent', 'dome', 2.1, 1.3, 1.05],
  ['tent', 'tunnel', 5.2, 3.0, 2.0],
  ['tent', 'tworoom', 5.6, 3.4, 2.1],
  ['tent', 'cabin', 3.0, 3.0, 2.1],
  ['tent', 'bell', 4.0, 4.0, 2.5],
  ['tent', 'tipi', 4.2, 4.2, 2.6],
  ['tarp', 'hexa', 5.7, 5.0, 2.8],
  ['tarp', 'rect', 4.0, 4.0, 2.4],
  ['car', 'sedan', 4.7, 1.8, 1.45],
  ['car', 'suv', 4.7, 1.85, 1.7],
  ['car', 'van', 5.0, 1.95, 1.95],
  ['table', '', 1.2, 0.6, 0.7],
  ['chair', '', 0.6, 0.55, 0.8],
  ['person', '', 0.5, 0.35, 1.7],
  ['person', '', 0.3, 0.5, 1.75],
  // Odd sizes a user might type in.
  ['tent', 'tunnel', 1.5, 4.0, 0.9],
  ['tarp', 'hexa', 3.0, 6.0, 1.8],
  ['car', 'van', 3.0, 2.5, 3.0],
];

function item(kind: ItemKind, shape: ItemShape, l: number, w: number, h: number, extra: Partial<Item> = {}): Item {
  return { id: 1, kind, shape, name: '', l, w, h, color: 0x6f8f72, x: 0, z: 0, rot: 0, ...extra };
}

function bounds(object: THREE.Object3D): THREE.Box3 {
  object.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object, true);
}

describe('item models', () => {
  it.each(CASES)('%s %s %s × %s × %s fills its box exactly', (kind, shape, l, w, h) => {
    const box = bounds(buildModel(item(kind, shape, l, w, h)));
    expect(box.min.x).toBeCloseTo(-l / 2, 3);
    expect(box.max.x).toBeCloseTo(l / 2, 3);
    expect(box.min.z).toBeCloseTo(-w / 2, 3);
    expect(box.max.z).toBeCloseTo(w / 2, 3);
    expect(Math.abs(box.min.y)).toBeLessThan(MM);
    expect(Math.abs(box.max.y - h)).toBeLessThan(MM);
  });

  it.each(CASES)('%s %s %s × %s × %s is designed to its box (fit correction under 2%%)', (kind, shape, l, w, h) => {
    const scale = buildModel(item(kind, shape, l, w, h)).userData.fitScale as number[];
    for (const s of scale) expect(Math.abs(s - 1)).toBeLessThan(0.02);
  });

  it('stands a tipi on its whole l × w rectangle, the outline the fit check uses', () => {
    const [l, w] = [4.4, 3.8];
    const model = buildModel(item('tent', 'tipi', l, w, 2.8));
    const canvas = model.children[0] as THREE.Mesh;
    const pos = canvas.geometry.getAttribute('position');
    // Within a centimetre: the fit to the box shrinks the canvas a hair to make room for the poles.
    const CM = 0.01;
    const hasVertex = (x: number, z: number) =>
      Array.from({ length: pos.count }, (_, i) => i).some(
        (i) => Math.abs(pos.getX(i) - x) < CM && Math.abs(pos.getY(i)) < MM && Math.abs(pos.getZ(i) - z) < CM,
      );
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) expect(hasVertex((sx * l) / 2, (sz * w) / 2)).toBe(true);
  });

  it('uses the item colour as the main colour', () => {
    const model = buildModel(item('tent', 'dome', 3, 3, 1.8, { color: 0x123456 }));
    const colours = model.children.map((m) => ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex());
    expect(colours).toContain(0x123456);
  });

  it('turns models the same way as worldFootprint', () => {
    const placed = item('car', 'sedan', 4.7, 1.8, 1.45, { x: 1.2, z: -0.7, rot: 30 });
    const root = new THREE.Group().add(buildModel(placed));
    placeItem(root, placed);
    root.updateMatrixWorld(true);
    // The model's local box corners, taken to the world, are the rectangle footprint's corners.
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => new THREE.Vector3((sx * placed.l) / 2, 0, (sz * placed.w) / 2).applyMatrix4(root.matrixWorld));
    const footprint = worldFootprint(placed);
    corners.forEach((c, i) => {
      expect(c.x).toBeCloseTo(footprint[i][0], 6);
      expect(c.z).toBeCloseTo(footprint[i][1], 6);
    });
    // And the front of the car (+X locally) points where the footprint says.
    const nose = new THREE.Vector3(placed.l / 2, 0, 0).applyMatrix4(root.matrixWorld);
    const front = [(footprint[1][0] + footprint[2][0]) / 2, (footprint[1][1] + footprint[2][1]) / 2];
    expect(nose.x).toBeCloseTo(front[0], 6);
    expect(nose.z).toBeCloseTo(front[1], 6);
  });
});
