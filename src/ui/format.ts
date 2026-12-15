/** Wording and number formatting shared by the panels. */
import type { ItemKind, Status, SurfaceType } from '../api';

export const SURFACE_LABELS: Record<SurfaceType, string> = {
  grass: '草地',
  gravel: '碎石',
  deck: '棧板',
  concrete: '水泥',
  mixed: '混合',
  other: '其他',
};

export const STATUS_TEXT: Record<Status, string> = { ok: '沒問題', warn: '要注意', error: '放不下' };

/** 4.80 → "4.8", 5 → "5". */
export function num(n: number, digits = 2): string {
  return String(Number(n.toFixed(digits)));
}

/** Cars are edited in metres; everything else in centimetres, as manufacturers publish them. */
export function usesMetres(kind: ItemKind): boolean {
  return kind === 'car';
}

export function itemSize(x: { kind: ItemKind; l: number; w: number; h: number }, withHeight = false): string {
  const dims = withHeight ? [x.l, x.w, x.h] : [x.l, x.w];
  return usesMetres(x.kind)
    ? `${dims.map((m) => num(m)).join(' × ')} m`
    : `${dims.map((m) => Math.round(m * 100)).join(' × ')} cm`;
}

export function capacityLabel(capacity: string): string {
  return /人$/.test(capacity) ? capacity : `${capacity} 人`;
}

/** "2026-12-15" → "2026/12/15". */
export function dateLabel(iso: string): string {
  return iso.slice(0, 10).replace(/-/g, '/');
}

/** For matching typed search text: full-width → half-width, case-folded, 臺 → 台. */
export function normalise(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/臺/g, '台');
}
