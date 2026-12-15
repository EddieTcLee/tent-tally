/** Wording and number formatting shared by the panels. */
import type { Camp, Dim, ItemKind, Status, SurfaceType, Zone } from '../api';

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

/** "新竹縣 尖石鄉". */
export function campPlace(camp: Camp): string {
  return [camp.city, camp.district].filter(Boolean).join(' ') || '地點未標示';
}

/** Surface as published, shelter, and how many pitches: "草地 · 有雨棚 · 7 帳". */
export function zoneFacts(zone: Zone): string {
  const facts = [zone.surface || SURFACE_LABELS[zone.surfaceType]];
  if (zone.roofed && !zone.surface.includes('雨棚')) facts.push('有雨棚');
  if (zone.count !== null) facts.push(`${zone.count} ${zone.unit ?? ''}`.trim());
  return facts.join(' · ');
}

/** A published footprint as the campsite lists it, shorter side first: "5 × 8 m". */
export function dimSize(dim: Dim): string {
  return `${num(dim.w)} × ${num(dim.l)} m`;
}

/** "2026-12-15" → "2026/12/15". */
export function dateLabel(iso: string): string {
  return iso.slice(0, 10).replace(/-/g, '/');
}

/** For matching typed search text: full-width → half-width, case-folded, 臺 → 台. */
export function normalise(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/臺/g, '台');
}
