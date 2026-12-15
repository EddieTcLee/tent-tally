/**
 * Auto-arrange: a position for every item of a plan on a pitch.
 *
 * Items are handled as the axis-aligned bounding boxes of their footprints at 0° or 90°. A box holds
 * its footprint, so boxes that don't overlap mean footprints that don't; and every arrangement is
 * still run through checkPlan() before it is returned, so "it fits" is never a guess.
 *
 * For each fit level ('full': guy lines inside the pitch too; then 'body'):
 *   1. Big items (tents, cars) are packed with MaxRects, bottom-left rule, for every ordering and
 *      rotation choice when there are few of them and a fixed handful of each when there are many.
 *   2. Each packing is spread out (tents to the middle of the room they have, cars to the nearer
 *      edge) and ranked by how a camper would set up: tents lengthwise, cars against an edge.
 *   3. Small items (tables, chairs, people) go into the free space nearest the living area: under the
 *      tarp if there is one. If spreading left no room for them, they are placed around the tight
 *      packing instead and only then are the big items spread. Tarps go over the tents.
 */
import type { Arrangement, FitLevel, Item, Placement, Pt, Site } from '../api';
import { checkPlan, occupiesGround, ropeReserveApplies, tooTall } from './check';
import { worldFootprint } from './geometry2d';
import { clamp } from './sanitize';

type Rot = 0 | 90;
type Axis = 'x' | 'z';
type Span = readonly [number, number];

/** An axis-aligned box on the ground. */
interface Box {
  x: Span;
  z: Span;
}

/** One way to lay an item down: its rotation and the half-size of its bounding box at that rotation. */
interface Pose {
  rot: Rot;
  hx: number;
  hz: number;
  /** How far a tent's guy-line margin reaches past its body along X and Z (0 for everything else). */
  ropeX: number;
  ropeZ: number;
}

interface Piece {
  item: Item;
  /** Lengthwise along the pitch first; a single pose when the footprint is square. */
  poses: Pose[];
  /** Pieces with equal keys are interchangeable when packing. */
  key: string;
}

interface Placed {
  piece: Piece;
  pose: Pose;
  box: Box;
}

/** Packed big items, spread out, and how awkward the spread-out layout looks. */
interface Layout {
  packed: Placed[];
  spreadOut: Placed[];
  awkwardness: number;
}

interface Search {
  items: readonly Item[];
  site: Site;
  ropeMargin: number;
  pitch: Box;
  fit: FitLevel;
}

/** Slack for floating-point noise; far below checkPlan's tolerances, so it can't hide a real overlap. */
const EPS = 1e-6;
/** Above these counts the orderings / rotation choices of the big items are sampled, not all tried. */
const MAX_ORDERS = 24;
const MAX_TURN_SETS = 16;
/**
 * Big-item sequences packed per fit level, times n² for n big items (spreading one layout costs
 * about n² box comparisons). Never binds below 8 big items; for 60 it allows 5 sequences.
 */
const SEQUENCE_BUDGET = 20_000;
/** Big-item layouts that get as far as placing the small items, per fit level. */
const MAX_COMPLETIONS = 8;
const SPREAD_PASSES = 8;
const AXES: readonly Axis[] = ['x', 'z'];

export function findArrangement(items: readonly Item[], site: Site, ropeMargin: number): Arrangement | null {
  if (items.some((item) => tooTall(item, site))) return null;
  const pitch: Box = { x: [-site.l / 2, site.l / 2], z: [-site.w / 2, site.w / 2] };
  const pieces = items.map((item) => toPiece(item, site, ropeMargin));
  if (!roughlyFits(pieces, pitch)) return null;
  const levels: FitLevel[] = ropeReserveApplies(items, ropeMargin) ? ['full', 'body'] : ['full'];
  for (const fit of levels) {
    const found = arrange(pieces, { items, site, ropeMargin, pitch, fit });
    if (found) return found;
  }
  return null;
}

function arrange(pieces: Piece[], s: Search): Arrangement | null {
  const big = pieces.filter(isBig).sort(packingOrder);
  if (!big.every((piece) => fitsAlone(piece, s))) return null;
  const small = pieces.filter((p) => occupiesGround(p.item.kind) && !isBig(p)).sort((a, b) => area(b) - area(a));
  const tarps = pieces.filter((p) => !occupiesGround(p.item.kind));

  // The first layout with nothing awkward about it is tried at once; the rest wait, best first.
  const awkward: Layout[] = [];
  let completions = 0;
  let budget = Math.max(1, Math.floor(SEQUENCE_BUDGET / big.length ** 2));
  for (const sequence of sequences(big)) {
    if (budget-- === 0) break;
    const packed = pack(sequence, s);
    if (!packed) continue;
    const spreadOut = spread(packed, [], s);
    const layout = { packed, spreadOut, awkwardness: awkwardness(spreadOut, s.pitch) };
    if (layout.awkwardness > 0) {
      awkward.push(layout);
      continue;
    }
    const done = complete(layout, small, tarps, s);
    if (done) return done;
    if (++completions === MAX_COMPLETIONS) return null;
  }
  awkward.sort((a, b) => a.awkwardness - b.awkwardness);
  for (const layout of awkward.slice(0, MAX_COMPLETIONS - completions)) {
    const done = complete(layout, small, tarps, s);
    if (done) return done;
  }
  return null;
}

// --- pieces ----------------------------------------------------------------------------------

function toPiece(item: Item, site: Site, ropeMargin: number): Piece {
  const flat = pose(item, 0, ropeMargin);
  const turned = pose(item, 90, ropeMargin);
  const square = Math.abs(flat.hx - flat.hz) < EPS;
  const lengthwise = flat.hx >= flat.hz === site.l >= site.w;
  const poses = square ? [flat] : lengthwise ? [flat, turned] : [turned, flat];
  return { item, poses, key: [item.kind, flat.hx, flat.hz, flat.ropeX, flat.ropeZ].join() };
}

function pose(item: Item, rot: Rot, ropeMargin: number): Pose {
  const atOrigin = { ...item, x: 0, z: 0, rot };
  const [hx, hz] = halfSize(worldFootprint(atOrigin));
  if (item.kind !== 'tent' || ropeMargin <= 0) return { rot, hx, hz, ropeX: 0, ropeZ: 0 };
  const [rx, rz] = halfSize(worldFootprint(atOrigin, ropeMargin));
  return { rot, hx, hz, ropeX: rx - hx, ropeZ: rz - hz };
}

/** Half-size of the smallest origin-centred box holding `poly`. */
function halfSize(poly: Pt[]): [number, number] {
  return [Math.max(...poly.map(([x]) => Math.abs(x))), Math.max(...poly.map(([, z]) => Math.abs(z)))];
}

function isBig({ item }: Piece): boolean {
  return item.kind === 'tent' || item.kind === 'car';
}

function area({ poses: [p] }: Piece): number {
  return 4 * p.hx * p.hz;
}

/** Tents before cars, bigger before smaller, interchangeable pieces next to each other. */
function packingOrder(a: Piece, b: Piece): number {
  const kindRank = (p: Piece) => (p.item.kind === 'tent' ? 0 : 1);
  return kindRank(a) - kindRank(b) || area(b) - area(a) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** Cheap necessary conditions: every item fits on its own, and the ground items' boxes fit by area. */
function roughlyFits(pieces: Piece[], pitch: Box): boolean {
  const groundArea = pieces.filter((p) => occupiesGround(p.item.kind)).reduce((sum, p) => sum + area(p), 0);
  return (
    groundArea <= length(pitch.x) * length(pitch.z) + EPS &&
    pieces.every((piece) => fitsAlone(piece, { pitch, fit: 'body' }))
  );
}

function fitsAlone(piece: Piece, s: Pick<Search, 'pitch' | 'fit'>): boolean {
  return piece.poses.some((p) => fits(p, roomFor(p, s)));
}

/** Where the body's box may go: the pitch, less a tent's guy-line margin when going for 'full'. */
function roomFor(pose: Pose, { pitch, fit }: Pick<Search, 'pitch' | 'fit'>): Box {
  if (fit === 'body') return pitch;
  return {
    x: [pitch.x[0] + pose.ropeX, pitch.x[1] - pose.ropeX],
    z: [pitch.z[0] + pose.ropeZ, pitch.z[1] - pose.ropeZ],
  };
}

// --- big items -------------------------------------------------------------------------------

/** Big items in packing order with a pose each: every distinct combination when few, a sample when many. */
function* sequences(big: Piece[]): Generator<[Piece, Pose][]> {
  const seen = new Set<string>();
  const turnSets = turnChoices(big);
  for (const order of orderings(big)) {
    for (const turned of turnSets) {
      const sequence = order.map((piece): [Piece, Pose] => [piece, piece.poses[turned.has(piece) ? 1 : 0]]);
      const signature = sequence.map(([piece, pose]) => `${piece.key}@${pose.rot}`).join('|');
      if (seen.has(signature)) continue;
      seen.add(signature);
      yield sequence;
    }
  }
}

/** `big` (already in packing order) first; interchangeable pieces are not swapped among themselves. */
function orderings(big: Piece[]): Piece[][] {
  if (countOrderings(big) <= MAX_ORDERS) return distinctOrderings(big);
  const carsFirst = [...big].sort((a, b) => Number(b.item.kind === 'car') - Number(a.item.kind === 'car'));
  const longestFirst = [...big].sort((a, b) => longSide(b) - longSide(a));
  return [big, carsFirst, longestFirst];
}

function distinctOrderings(pieces: Piece[]): Piece[][] {
  if (pieces.length <= 1) return [pieces];
  return pieces.flatMap((first, i) =>
    pieces.findIndex((p) => p.key === first.key) === i
      ? distinctOrderings(pieces.filter((_, j) => j !== i)).map((rest) => [first, ...rest])
      : [],
  );
}

function countOrderings(pieces: Piece[]): number {
  const groups = new Map<string, number>();
  for (const { key } of pieces) groups.set(key, (groups.get(key) ?? 0) + 1);
  return [...groups.values()].reduce((count, size) => count / factorial(size), factorial(pieces.length));
}

function factorial(n: number): number {
  return n <= 1 ? 1 : n * factorial(n - 1);
}

function longSide({ poses: [p] }: Piece): number {
  return 2 * Math.max(p.hx, p.hz);
}

/** Which pieces to turn across the pitch: fewest turned first. */
function turnChoices(big: Piece[]): Set<Piece>[] {
  const turnable = big.filter((piece) => piece.poses.length > 1);
  const combinations = 2 ** turnable.length;
  if (combinations > MAX_TURN_SETS) {
    return [new Set(), ...turnable.map((piece) => new Set([piece])), new Set(turnable)];
  }
  const masks = Array.from({ length: combinations }, (_, mask) => mask);
  masks.sort((a, b) => bitCount(a) - bitCount(b) || a - b);
  return masks.map((mask) => new Set(turnable.filter((_, i) => mask & (1 << i))));
}

function bitCount(n: number): number {
  return n === 0 ? 0 : (n & 1) + bitCount(n >>> 1);
}

/** MaxRects with the bottom-left rule: each box goes where its far Z edge, then its near X edge, is lowest. */
function pack(sequence: [Piece, Pose][], s: Search): Placed[] | null {
  let free: Box[] = [s.pitch];
  const placed: Placed[] = [];
  for (const [piece, pose] of sequence) {
    const room = roomFor(pose, s);
    let best: Box | null = null;
    for (const f of free) {
      const box = boxFrom(Math.max(f.x[0], room.x[0]), Math.max(f.z[0], room.z[0]), pose);
      if (!contains(f, box) || !contains(room, box)) continue;
      if (!best || box.z[1] < best.z[1] - EPS || (box.z[1] <= best.z[1] + EPS && box.x[0] < best.x[0])) best = box;
    }
    if (!best) return null;
    placed.push({ piece, pose, box: best });
    free = subtract(free, best);
  }
  return placed;
}

/**
 * Slides each movable box along X, then Z, within the gap its neighbours leave it, until nothing moves
 * (at most SPREAD_PASSES rounds): tents to the middle of their gap, so a group ends up evenly spaced
 * and centred; cars to the end nearer the pitch edge. A box never leaves its gap, so the layout never
 * gains an overlap.
 */
function spread(movable: Placed[], fixed: Placed[], s: Search): Placed[] {
  const out = movable.map((p) => ({ ...p }));
  const everything = [...out, ...fixed];
  for (let pass = 0, moved = true; moved && pass < SPREAD_PASSES; pass++) {
    moved = false;
    for (const p of out) {
      for (const axis of AXES) {
        const box = slide(p, axis, gap(p, axis, everything, roomFor(p.pose, s)));
        moved ||= Math.abs(box[axis][0] - p.box[axis][0]) > EPS;
        p.box = box;
      }
    }
  }
  return out;
}

/** The span along `axis` that `p` can slide in without leaving `room` or running into the rest of `everything`. */
function gap(p: Placed, axis: Axis, everything: Placed[], room: Box): Span {
  const across = axis === 'x' ? 'z' : 'x';
  const { box } = p;
  let [lo, hi] = room[axis];
  for (const other of everything) {
    if (other === p || !spansOverlap(other.box[across], box[across])) continue;
    if (other.box[axis][1] <= box[axis][0] + EPS) lo = Math.max(lo, other.box[axis][1]);
    else if (other.box[axis][0] >= box[axis][1] - EPS) hi = Math.min(hi, other.box[axis][0]);
  }
  return [lo, hi];
}

function slide({ piece, box }: Placed, axis: Axis, [lo, hi]: Span): Box {
  const [a, b] = box[axis];
  const size = b - a;
  const start = piece.item.kind === 'car' ? (a + b <= 0 ? lo : hi - size) : (lo + hi - size) / 2;
  const span: Span = [start, start + size];
  return axis === 'x' ? { x: span, z: box.z } : { x: box.x, z: span };
}

/** How many big items are set up unlike a camper would: tents across the pitch, cars off every edge. */
function awkwardness(layout: Placed[], pitch: Box): number {
  return layout.filter(({ piece, pose, box }) =>
    piece.item.kind === 'tent' ? pose !== piece.poses[0] : !touchesEdge(box, pitch),
  ).length;
}

function touchesEdge(box: Box, pitch: Box): boolean {
  return AXES.some(
    (axis) => Math.abs(box[axis][0] - pitch[axis][0]) < EPS || Math.abs(box[axis][1] - pitch[axis][1]) < EPS,
  );
}

// --- small items, tarps, check -----------------------------------------------------------------

function complete({ packed, spreadOut }: Layout, small: Piece[], tarps: Piece[], s: Search): Arrangement | null {
  let ground: Placed[] | null = null;
  const loose = placeSmall(small, spreadOut, tarps, s.pitch);
  if (loose) {
    ground = [...spreadOut, ...loose];
  } else {
    const tight = placeSmall(small, packed, tarps, s.pitch);
    if (tight) ground = [...spread(packed, tight, s), ...tight];
  }
  if (!ground) return null;

  const overhead: Placed[] = [];
  for (const tarp of tarps) {
    const placed = placeTarp(tarp, ground, s.pitch);
    if (!placed) return null;
    overhead.push(placed);
  }
  return verify([...ground, ...overhead], s);
}

/**
 * Each small item, biggest first, in the free spot nearest the living area: clear of the tents' guy
 * lines when they all fit that way, else only clear of the big items' bodies.
 */
function placeSmall(small: Piece[], big: Placed[], tarps: Piece[], pitch: Box): Placed[] | null {
  const target = livingArea(big, tarps, pitch);
  const hasRopes = big.some(({ pose }) => pose.ropeX > 0 || pose.ropeZ > 0);
  const offRopes = hasRopes ? placeAround(small, big.map(ropeBox), target, pitch) : null;
  return offRopes ?? placeAround(small, big.map((p) => p.box), target, pitch);
}

function ropeBox({ box, pose }: Placed): Box {
  return {
    x: [box.x[0] - pose.ropeX, box.x[1] + pose.ropeX],
    z: [box.z[0] - pose.ropeZ, box.z[1] + pose.ropeZ],
  };
}

function placeAround(small: Piece[], obstacles: Box[], [tx, tz]: Pt, pitch: Box): Placed[] | null {
  let free = obstacles.reduce((rects, obstacle) => subtract(rects, obstacle), [pitch]);
  const placed: Placed[] = [];
  for (const piece of small) {
    let best: Placed | null = null;
    let bestDistance = Infinity;
    for (const pose of piece.poses) {
      for (const f of free) {
        if (!fits(pose, f)) continue;
        const x = clamp(tx, [f.x[0] + pose.hx, f.x[1] - pose.hx]);
        const z = clamp(tz, [f.z[0] + pose.hz, f.z[1] - pose.hz]);
        const distance = Math.hypot(x - tx, z - tz);
        if (distance < bestDistance - EPS) {
          best = { piece, pose, box: boxAround(x, z, pose) };
          bestDistance = distance;
        }
      }
    }
    if (!best) return null;
    placed.push(best);
    free = subtract(free, best.box);
  }
  return placed;
}

/** Where people will sit: under the first tarp, else the middle of the pitch. */
function livingArea(big: Placed[], tarps: Piece[], pitch: Box): Pt {
  const tarp = tarps.length > 0 ? placeTarp(tarps[0], big, pitch) : null;
  return centre(tarp?.box ?? pitch);
}

/** Over the middle of the tents (of the pitch if there are none), lengthwise if it fits, inside the pitch. */
function placeTarp(piece: Piece, ground: Placed[], pitch: Box): Placed | null {
  const tents = ground.filter((p) => p.piece.item.kind === 'tent').map((p) => p.box);
  const [cx, cz] = centre(tents.length > 0 ? union(tents) : pitch);
  const pose = piece.poses.find((p) => fits(p, pitch));
  if (!pose) return null;
  const x = clamp(cx, [pitch.x[0] + pose.hx, pitch.x[1] - pose.hx]);
  const z = clamp(cz, [pitch.z[0] + pose.hz, pitch.z[1] - pose.hz]);
  return { piece, pose, box: boxAround(x, z, pose) };
}

/** The arrangement, if checkPlan() agrees it has no errors and it reaches the fit level searched for. */
function verify(placed: Placed[], s: Search): Arrangement | null {
  const byId = new Map(placed.map((p): [number, Placement] => [p.piece.item.id, toPlacement(p)]));
  const placements = s.items.map((item) => byId.get(item.id)!);
  const items = s.items.map((item, i) => ({ ...item, ...placements[i] }));
  const { issues } = checkPlan({ site: s.site, items, ropeMargin: s.ropeMargin });
  if (issues.some((issue) => issue.level === 'error')) return null;
  const fit: FitLevel = issues.some((issue) => issue.code === 'rope-outside') ? 'body' : 'full';
  return s.fit === 'full' && fit !== 'full' ? null : { placements, fit };
}

function toPlacement({ piece, pose, box }: Placed): Placement {
  const [x, z] = centre(box);
  return { id: piece.item.id, x: mm(x), z: mm(z), rot: pose.rot };
}

/** Rounded to the millimetre, as share links keep it (and never -0). */
function mm(v: number): number {
  return Math.round(v * 1000) / 1000 + 0;
}

// --- boxes -------------------------------------------------------------------------------------

/**
 * MaxRects split: every free rectangle `used` cuts into is replaced by the up to four maximal pieces
 * around it. A piece lying inside another rectangle is dropped (of two equal pieces, the first is
 * kept). Only pieces need that test: they are cut from rectangles that were inside no other.
 */
function subtract(free: Box[], used: Box): Box[] {
  const kept: Box[] = [];
  const pieces: Box[] = [];
  for (const f of free) {
    if (!overlaps(f, used)) {
      kept.push(f);
      continue;
    }
    if (used.x[0] > f.x[0] + EPS) pieces.push({ x: [f.x[0], used.x[0]], z: f.z });
    if (used.x[1] < f.x[1] - EPS) pieces.push({ x: [used.x[1], f.x[1]], z: f.z });
    if (used.z[0] > f.z[0] + EPS) pieces.push({ x: f.x, z: [f.z[0], used.z[0]] });
    if (used.z[1] < f.z[1] - EPS) pieces.push({ x: f.x, z: [used.z[1], f.z[1]] });
  }
  const maximal = pieces.filter(
    (p, i) =>
      !kept.some((g) => contains(g, p)) &&
      !pieces.some((q, j) => j !== i && contains(q, p) && (j < i || !contains(p, q))),
  );
  return [...kept, ...maximal];
}

function boxAround(x: number, z: number, pose: Pose): Box {
  return { x: [x - pose.hx, x + pose.hx], z: [z - pose.hz, z + pose.hz] };
}

function boxFrom(x0: number, z0: number, pose: Pose): Box {
  return { x: [x0, x0 + 2 * pose.hx], z: [z0, z0 + 2 * pose.hz] };
}

function fits(pose: Pose, room: Box): boolean {
  return 2 * pose.hx <= length(room.x) + EPS && 2 * pose.hz <= length(room.z) + EPS;
}

// contains() and overlaps() are the innermost loop of the search, hence spelled out per axis.
function contains(outer: Box, inner: Box): boolean {
  return (
    outer.x[0] <= inner.x[0] + EPS &&
    inner.x[1] <= outer.x[1] + EPS &&
    outer.z[0] <= inner.z[0] + EPS &&
    inner.z[1] <= outer.z[1] + EPS
  );
}

function overlaps(a: Box, b: Box): boolean {
  return spansOverlap(a.x, b.x) && spansOverlap(a.z, b.z);
}

function spansOverlap(a: Span, b: Span): boolean {
  return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > EPS;
}

function union(boxes: Box[]): Box {
  const span = (axis: Axis): Span => [
    Math.min(...boxes.map((b) => b[axis][0])),
    Math.max(...boxes.map((b) => b[axis][1])),
  ];
  return { x: span('x'), z: span('z') };
}

function centre(box: Box): Pt {
  return [(box.x[0] + box.x[1]) / 2, (box.z[0] + box.z[1]) / 2];
}

function length(span: Span): number {
  return span[1] - span[0];
}
