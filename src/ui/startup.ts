/**
 * What the app opens with: the saved plan, then a share link (`#p=…`) on top of it.
 *
 * Start-up loads are "fresh" (no undo step), so one undo can't empty the plan the user just
 * opened. A link opened over a saved plan with something in it is a normal, recorded load instead:
 * one undo brings the user's own plan back, and their saved copy is only replaced once they edit.
 */
import type { Plan, Store } from '../api';
import { DEFAULT_PLAN } from '../core/store';
import { SHARE_PREFIX } from './share';

export type LinkResult =
  | 'none'
  /** Opened; nothing of the user's own was replaced. */
  | 'loaded'
  /** Opened over the user's own plan, which one undo brings back. */
  | 'loaded-over-own'
  | 'invalid';

export const LINK_MESSAGES: Record<Exclude<LinkResult, 'none'>, string> = {
  loaded: '已開啟分享的配置',
  'loaded-over-own': '已開啟分享的配置，按「復原」可回到你原本的配置',
  invalid: '分享連結無法讀取，已顯示上次的配置',
};

/** Something worth getting back: gear on the pitch, or a pitch other than the default one. */
export function hasOwnWork(plan: Plan): boolean {
  const [s, d] = [plan.site, DEFAULT_PLAN.site];
  return (
    plan.items.length > 0 ||
    s.l !== d.l ||
    s.w !== d.w ||
    s.surface !== d.surface ||
    s.roofH !== undefined ||
    s.roofed === true ||
    s.campId !== undefined
  );
}

/**
 * Loads the plan from `hash`, if it is a share link. `fresh`: it becomes the starting point with
 * no undo history; otherwise it is recorded like any edit.
 */
export function openShareHash(store: Store, hash: string, fresh: boolean): LinkResult {
  if (!hash.startsWith(SHARE_PREFIX)) return 'none';
  const before = store.get();
  const ok = store.loadShareString(hash.slice(SHARE_PREFIX.length), fresh ? { fresh: true } : undefined);
  if (!ok) return 'invalid';
  return !fresh && hasOwnWork(before) ? 'loaded-over-own' : 'loaded';
}

/** Start-up order: the saved plan (fresh), then the link from `hash` on top of it. */
export function openAtStartUp(store: Store, hash: string, loadSaved: (store: Store) => boolean): LinkResult {
  const own = loadSaved(store) && hasOwnWork(store.get());
  return openShareHash(store, hash, !own);
}
