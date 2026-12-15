/** Does everything fit? Turns a plan into a list of problems with ready-to-show messages. */
import type { CheckResult, Issue, Item, ItemKind, Plan, Pt, Site, Status } from '../api';
import { KIND_LABELS } from './catalog';
import { overhang, polygonsOverlap, worldFootprint } from './geometry2d';

export { worldFootprint } from './geometry2d';

/** Overhangs and height excesses up to half a centimetre are measuring noise, not problems. */
export const FIT_TOLERANCE = 0.005;

const GROUND_KINDS: ReadonlySet<ItemKind> = new Set(['tent', 'car', 'table', 'chair', 'person']);
const HEIGHT_LIMITED_KINDS: ReadonlySet<ItemKind> = new Set(['tent', 'tarp', 'car']);
const SEVERITY: Record<Status, number> = { ok: 0, warn: 1, error: 2 };

/** Tarps hang overhead; everything else takes up ground and must not overlap other ground items. */
export function occupiesGround(kind: ItemKind): boolean {
  return GROUND_KINDS.has(kind);
}

/** Taller than the pitch's published clear height: a 'too-tall' error. Only tents, tarps and cars count. */
export function tooTall(item: Item, site: Site): boolean {
  return HEIGHT_LIMITED_KINDS.has(item.kind) && site.roofH !== undefined && item.h - site.roofH > FIT_TOLERANCE;
}

/** A guy-line margin is reserved around tents only, and only when the margin is above zero. */
export function reservesRope(item: Item, ropeMargin: number): boolean {
  return item.kind === 'tent' && ropeMargin > 0;
}

/** Whether `ropeMargin` changes anything for these items; when it doesn't, every fit is 'full'. */
export function ropeReserveApplies(items: readonly Item[], ropeMargin: number): boolean {
  return items.some((item) => reservesRope(item, ropeMargin));
}

export function checkPlan(plan: Plan): CheckResult {
  const bodies = new Map(plan.items.map((item) => [item.id, worldFootprint(item)]));
  const issues: Issue[] = [
    ...plan.items.flatMap((item) => boundaryIssue(item, bodies.get(item.id)!, plan)),
    ...overlapIssues(plan.items, bodies),
    ...plan.items.flatMap((item) => heightIssue(item, plan.site)),
  ];

  const byItem = new Map<number, Status>(plan.items.map((item) => [item.id, 'ok']));
  for (const issue of issues) {
    for (const id of [issue.itemId, issue.otherId]) {
      if (id !== undefined) byItem.set(id, worse(byItem.get(id) ?? 'ok', issue.level));
    }
  }
  const status = issues.reduce<Status>((acc, issue) => worse(acc, issue.level), 'ok');
  return { status, issues, byItem };
}

function boundaryIssue(item: Item, body: Pt[], plan: Plan): Issue[] {
  const bodyOut = overhang(body, plan.site);
  if (bodyOut > FIT_TOLERANCE) {
    return [issue(item, 'error', 'outside', `${quote(item)}超出營位 ${cm(bodyOut)} cm`)];
  }
  if (!reservesRope(item, plan.ropeMargin)) return [];
  const ropeOut = overhang(worldFootprint(item, plan.ropeMargin), plan.site);
  if (ropeOut > FIT_TOLERANCE) {
    return [issue(item, 'warn', 'rope-outside', `${quote(item)}營繩範圍超出營位 ${cm(ropeOut)} cm`)];
  }
  return [];
}

function overlapIssues(items: Item[], bodies: Map<number, Pt[]>): Issue[] {
  const ground = items.filter((item) => occupiesGround(item.kind));
  // Broad phase: convex outlines whose bounding boxes don't overlap can't overlap either.
  const boxes = ground.map((item) => boundingBox(bodies.get(item.id)!));
  const issues: Issue[] = [];
  for (let i = 0; i < ground.length; i++) {
    for (let j = i + 1; j < ground.length; j++) {
      const [a, b] = [ground[i], ground[j]];
      if (!boxesOverlap(boxes[i], boxes[j])) continue;
      if (polygonsOverlap(bodies.get(a.id)!, bodies.get(b.id)!)) {
        issues.push({ ...issue(a, 'error', 'overlap', `${quote(a)}與${quote(b)}重疊`), otherId: b.id });
      }
    }
  }
  return issues;
}

/** [minX, maxX, minZ, maxZ] */
function boundingBox(poly: Pt[]): [number, number, number, number] {
  const xs = poly.map(([x]) => x);
  const zs = poly.map(([, z]) => z);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}

function boxesOverlap(a: readonly number[], b: readonly number[]): boolean {
  return a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];
}

/**
 * Against a known clear height: an error when too tall. Under a shelter whose height isn't published:
 * a warning for every tent, tarp and car, since nothing can be checked and none of them is short.
 */
function heightIssue(item: Item, site: Site): Issue[] {
  if (!HEIGHT_LIMITED_KINDS.has(item.kind)) return [];
  const { roofH } = site;
  if (roofH === undefined) {
    if (site.roofed !== true) return [];
    return [issue(item, 'warn', 'roof-unknown', `${quote(item)}高 ${cm(item.h)} cm，雨棚淨高未公布，請向營區確認`)];
  }
  if (!tooTall(item, site)) return [];
  return [issue(item, 'error', 'too-tall', `${quote(item)}高 ${cm(item.h)} cm，超過雨棚淨高 ${cm(roofH)} cm`)];
}

function issue(item: Item, level: Issue['level'], code: Issue['code'], message: string): Issue {
  return { itemId: item.id, level, code, message };
}

function quote(item: Item): string {
  return `「${item.name.trim() || KIND_LABELS[item.kind]}」`;
}

function cm(metres: number): number {
  return Math.round(metres * 100);
}

function worse(a: Status, b: Status): Status {
  return SEVERITY[b] > SEVERITY[a] ? b : a;
}
