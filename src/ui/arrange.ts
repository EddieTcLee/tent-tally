/** 自動排列 and applying a looked-up pitch: each is one store transaction, so one undo restores it. */
import type { FitLevel, Placement, Site, Store } from '../api';
import { findArrangement } from '../core/arrange';
import { ropeReserveApplies } from '../core/check';
import { toast } from './toast';

/** Moves the items to `placements`, on `site` if given, as a single undo step. */
export function applyArrangement(store: Store, placements: readonly Placement[], site?: Site): void {
  store.transact(() => {
    if (site) store.setSite(site);
    for (const { id, x, z, rot } of placements) store.updateItem(id, { x, z, rot });
  });
}

/** Re-arranges the current items on the current pitch, or explains why it didn't. */
export function autoArrange(store: Store): void {
  const plan = store.get();
  if (plan.items.length === 0) return;
  const found = findArrangement(plan.items, plan.site, plan.ropeMargin);
  if (!found) {
    toast('找不到放得下的排法，可能真的放不下，或需要手動微調');
    return;
  }
  applyArrangement(store, found.placements);
  toast(arrangedText(found.fit, ropeReserveApplies(plan.items, plan.ropeMargin)));
}

/** Mentions the guy-line margin only when one was reserved (a rope margin above zero and a tent). */
export function arrangedText(fit: FitLevel, ropeChecked: boolean): string {
  if (fit === 'body') return '排好了，但營繩範圍會超出營位';
  return ropeChecked ? '已自動排好（含營繩預留）' : '已自動排好';
}
