/**
 * Item models, built from code alone (no DOM, no assets) so they can be tested headlessly.
 * Every model exactly fills the item's l × w × h box — length along local X, width along local Z,
 * standing on y = 0 — so what the user sees is what the fit check measures.
 */
import type * as THREE from 'three';
import type { Item } from '../../api';
import { buildChair, buildPerson, buildTable } from './furniture';
import { fitToBox } from './parts';
import { buildTarp } from './tarps';
import { buildTent } from './tents';
import { buildCar } from './vehicles';

const BUILDERS: Record<Item['kind'], (item: Item) => THREE.Group> = {
  tent: buildTent,
  tarp: buildTarp,
  car: buildCar,
  table: buildTable,
  chair: buildChair,
  person: buildPerson,
};

export type ModelSpec = Pick<Item, 'kind' | 'shape' | 'l' | 'w' | 'h' | 'color'>;

/** Model in item-local space; place it with `placeItem`. */
export function buildModel(item: ModelSpec): THREE.Group {
  return fitToBox(BUILDERS[item.kind](item as Item), item.l, item.w, item.h);
}

/** Identifies everything a model's look depends on; rebuild only when this changes. */
export function modelKey(item: ModelSpec): string {
  return `${item.kind}|${item.shape}|${item.l}|${item.w}|${item.h}|${item.color}`;
}

/**
 * Puts an object where the item stands. `rot` is counter-clockwise seen from above, which is
 * three.js' positive rotation about +Y — the same convention as worldFootprint().
 */
export function placeItem(object: THREE.Object3D, item: Pick<Item, 'x' | 'z' | 'rot'>): void {
  object.position.set(item.x, 0, item.z);
  object.rotation.set(0, (item.rot * Math.PI) / 180, 0);
}
