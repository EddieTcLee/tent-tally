/** Commands on the selected item, shared by the selection bar, the item editor and the keyboard. */
import type { Item, ItemPreset, Store } from '../api';
import { MAX_ITEMS } from '../core/store';
import { toast } from './toast';

export const ROTATE_STEP = 15;
export const NUDGE = 0.05;

export function selectedItem(store: Store): Item | null {
  const id = store.selectedId();
  return id === null ? null : (store.get().items.find((item) => item.id === id) ?? null);
}

export function rotateSelected(store: Store, degrees: number): boolean {
  const item = selectedItem(store);
  if (item) store.updateItem(item.id, { rot: item.rot + degrees });
  return item !== null;
}

export function nudgeSelected(store: Store, dx: number, dz: number): boolean {
  const item = selectedItem(store);
  if (item) store.updateItem(item.id, { x: item.x + dx, z: item.z + dz });
  return item !== null;
}

/** Plans with more items than this can't be saved or shared, so nothing may add past it. */
export function atItemLimit(store: Store): boolean {
  return store.get().items.length >= MAX_ITEMS;
}

export const ITEM_LIMIT_TEXT = `最多可放 ${MAX_ITEMS} 件裝備（超過就無法儲存和分享），請先刪除一些。`;

/** Greys out a button that adds items while the plan is full; it stays focusable and explains on click. */
export function markLimit(btn: HTMLButtonElement, full: boolean): void {
  btn.setAttribute('aria-disabled', String(full));
  if (full) btn.title = ITEM_LIMIT_TEXT;
  else btn.removeAttribute('title');
}

/** The store selects the copy. */
export function duplicateSelected(store: Store): boolean {
  const item = selectedItem(store);
  if (!item) return false;
  if (atItemLimit(store) || !store.duplicateItem(item.id)) toast(ITEM_LIMIT_TEXT);
  return true;
}

/** Adds a preset, or explains why it can't. */
export function addPreset(store: Store, preset: ItemPreset): boolean {
  if (atItemLimit(store)) {
    toast(ITEM_LIMIT_TEXT);
    return false;
  }
  store.addItem(preset);
  return true;
}

export function removeSelected(store: Store): boolean {
  const item = selectedItem(store);
  if (item) {
    store.removeItem(item.id);
    toast(`已刪除「${item.name}」，可按復原找回`);
  }
  return item !== null;
}
