import type { Dim } from '../src/shared/types';

const NUM = '(\\d+(?:\\.\\d+)?)';
const UNIT = '(cm|公分|m|米|公尺)?';
/**
 * a × b, optionally × c, each with an optional unit. The third value may carry a height marker
 * in front ("x高2.5") or behind ("2.8H", "4M(高)").
 */
const DIM_RE = new RegExp(
  `${NUM}\\s*${UNIT}\\s*[x*]\\s*${NUM}\\s*${UNIT}(?:\\s*[x*]\\s*(高|h)?\\s*${NUM}\\s*${UNIT}\\s*(h|\\(高\\)|高)?)?`,
  'gi',
);
/**
 * Clear height, only with a height word in front: "高3M", "淨高2.4M", "高度:2.5M", "H2.8". "最高"
 * (the highest point, or "at most …") doesn't count. A range ("高2.75M-3.1M") gives both ends.
 */
const HEIGHT_RE = new RegExp(
  `(?:(?<!最)(?:限高|淨高|棚高|挑高|高度|高)|(?<![a-z])h)\\s*[:=]?\\s*${NUM}\\s*${UNIT}(?:\\s*[~/至到-]\\s*${NUM}\\s*${UNIT})?`,
  'gi',
);
/**
 * A number followed by one of these is not a length in metres: 台尺, 坪, feet, … A footprint or
 * height that ends in one is dropped rather than read as metres.
 */
const FOREIGN_UNIT_RE = /^\s*(?:台尺|尺|呎|坪|寸|吋|ft|feet|mm|公釐|毫米|公里|km|平方|平米)/i;
/** Words after a number that make it a count or the height of something else, not a clear height. */
const NOT_LENGTH_RE = /^\s*(?:以[上下內]|左右)?\s*(?:的)?\s*(?:人|位|帳|頂|車|輛|台|區|間|棟|組|床|個|張|份|圍籬|圍欄|籬|欄|樓|層|歲|元|kg|公斤)/i;
/** What follows "6x7" when it is furniture, not ground: "附6x7彈簧床", "2x1桌", "3x2帳篷". */
const NOT_GROUND_RE = /^\s*(?:[一-鿿]{0,3}(?:床|墊|桌|椅|櫃)|帳篷)/;

/** Plausible range for one side of a pitch, in metres. */
const MIN_SIDE = 1;
const MAX_SIDE = 60;
/** Without any unit, larger numbers are as likely centimetres, millimetres or feet as metres. */
const MAX_UNITLESS_SIDE = 30;
const MIN_HEIGHT = 1.5;
const MAX_HEIGHT = 8;
/** An unmarked third value is a height only when it looks like one: no taller than this, and lower than both sides. */
const MAX_UNMARKED_HEIGHT = 5;

const RANGE_SEP = '[/~〜至到-]';
const LEN_UNIT = '(?:m|米|公尺)?';

export function normalize(raw: string): string {
  return (
    raw
      .normalize('NFKC') // full-width digits/letters/punctuation -> ASCII
      .replace(/[×✕✖╳Ｘ＊]/g, 'x')
      .replace(/乘以?/g, 'x')
      .replace(/[長寬深]\s*(?=\d)/g, '') // 長12M*寬3M -> 12M*3M
      .replace(/約\s*(?=\d)/g, '')
      // 2米6 -> 2.6米. A digit glued to 米 always belongs to it ("3米5x4米" is 3.5 × 4); after a
      // space it does only when it doesn't start a footprint of its own ("長4米 3x5米").
      .replace(/(\d+)米(\d)(?![\d.])/g, '$1.$2米')
      .replace(/(\d+)\s*米\s+(\d)(?![\d.]*\s*(?:[x*]|m|米|公尺|cm|公分))/gi, '$1.$2米')
      // A side given as a range ("9/15Mx22": the pitch tapers; "5~6Mx8M", "3.5-4M*6M") counts as
      // its smaller end, whichever side of the x it is on.
      .replace(
        new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${LEN_UNIT}\\s*${RANGE_SEP}\\s*(\\d+(?:\\.\\d+)?)(?=\\s*${LEN_UNIT}\\s*[x*])`, 'gi'),
        (_, a, b) => String(Math.min(Number(a), Number(b))),
      )
      .replace(
        new RegExp(`([x*]\\s*)(\\d+(?:\\.\\d+)?)\\s*${LEN_UNIT}\\s*${RANGE_SEP}\\s*(\\d+(?:\\.\\d+)?)`, 'gi'),
        (_, x, a, b) => x + String(Math.min(Number(a), Number(b))),
      )
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function toMetres(value: number, unit: string | undefined, fallbackUnit: string | undefined): number {
  const u = (unit ?? fallbackUnit ?? '').toLowerCase();
  if (u === 'cm' || u === '公分') return value / 100;
  if (u) return value;
  // No unit anywhere: three-digit values such as 300*300 are centimetres.
  return value >= 100 ? value / 100 : value;
}

const round = (n: number) => Math.round(n * 100) / 100;

const CJK = '[\\u4e00-\\u9fff]';
const LABEL_BEFORE_RE = new RegExp(`(${CJK}{1,10})\\)?\\s*:?\\s*$`);
const LABEL_AFTER_RE = new RegExp(`^\\s*(${CJK}{1,8})`);
/** Words that introduce a footprint without naming it. */
const FILLER_PREFIX_RE = /^(?:另附|另有|此為|每帳|每|含|附)+/;
const WHOLE_BEFORE_RE = /總|全區|整區/;
const WHOLE_AFTER_RE = /^[^+、,;]*?(?:整區|全區)/;

/**
 * Name a footprint from the words around it: "棧板3M*3M 可使用空間5M*8M", "3M*3M主帳+3M*3.6M客廳帳".
 * `before` / `after` are the text between this footprint and its neighbours.
 */
function describe(before: string, after: string): Pick<Dim, 'label' | 'whole'> {
  const pre = LABEL_BEFORE_RE.exec(before)?.[1] ?? '';
  if (WHOLE_BEFORE_RE.test(pre) || WHOLE_AFTER_RE.test(after)) return { label: '全區', whole: true };

  const named = pre.replace(FILLER_PREFIX_RE, '');
  if (named) return { label: named };

  const post = LABEL_AFTER_RE.exec(after)?.[1];
  // Qualifiers that describe the pitch rather than name what goes on it.
  if (post && !/^(高|最|淨|棚高|挑高|每|附|含|不|限|可|約|以|左右|共)/.test(post)) return { label: post };
  return {};
}

/**
 * The footprint in one a × b (× c) match, or null when the match can't be trusted: an unknown unit,
 * furniture rather than ground, implausible sizes, or a third value that is neither a height nor
 * clearly not one. `h` is a clear height stated as the third value.
 */
function readMatch(m: RegExpMatchArray, after: string): { w: number; l: number; h?: number } | null {
  const [, a, ua, b, ub, hBefore, c, uc, hAfter] = m;
  if (FOREIGN_UNIT_RE.test(after) || NOT_GROUND_RE.test(after)) return null;

  const sharedUnit = ua || ub || uc;
  const x = toMetres(Number(a), ua, sharedUnit);
  const y = toMetres(Number(b), ub, sharedUnit);
  if (x < MIN_SIDE || y < MIN_SIDE || x > MAX_SIDE || y > MAX_SIDE) return null;
  if (!sharedUnit && Math.max(x, y) > MAX_UNITLESS_SIDE) return null;
  const dim: { w: number; l: number; h?: number } = { w: round(Math.min(x, y)), l: round(Math.max(x, y)) };
  if (c === undefined) return dim;

  // "3M*3M*2帳" (a count), "…x1.5M高圍籬" (a fence): not a clear height, and the footprint is unclear.
  if (NOT_LENGTH_RE.test(after)) return null;
  const h = toMetres(Number(c), uc, sharedUnit);
  const marked = Boolean(hBefore || hAfter);
  // "7.5M*7.5M*8M", "13M*13M*11M": more likely three sides of an irregular plot than a height.
  if (!marked && !(h <= MAX_UNMARKED_HEIGHT && h < x && h < y)) return null;
  if (h >= MIN_HEIGHT && h <= MAX_HEIGHT) dim.h = round(h);
  return dim;
}

/**
 * Extract pitch footprints from the free-text size column.
 * Returns [] when the text holds no usable dimensions ("詳請見商品資訊", empty, …). When in doubt
 * a footprint or height is left out: the app then asks for it instead of claiming a fit.
 */
export function parseSize(raw: string): Dim[] {
  const text = normalize(raw);
  if (!text) return [];

  const dims: Dim[] = [];
  const matches = [...text.matchAll(DIM_RE)];
  for (const [i, m] of matches.entries()) {
    const end = m.index + m[0].length;
    const dim: Dim | null = readMatch(m, text.slice(end));
    if (!dim) continue;
    const prevEnd = i > 0 ? matches[i - 1].index + matches[i - 1][0].length : 0;
    const nextStart = matches[i + 1]?.index ?? text.length;
    Object.assign(dim, describe(text.slice(prevEnd, m.index), text.slice(end, nextStart)));
    dims.push(dim);
  }
  if (dims.length === 0) return [];

  // Heights stated outside the a×b pattern ("5.4M*6M 高3M") apply to every footprint.
  // When several are given ("前高280cm，後高240cm", "高2.75M-3.1M") the lowest one limits what fits.
  const rest = text.replace(DIM_RE, ' ');
  const heights: number[] = [];
  for (const m of rest.matchAll(HEIGHT_RE)) {
    const after = rest.slice(m.index + m[0].length);
    if (FOREIGN_UNIT_RE.test(after) || NOT_LENGTH_RE.test(after)) continue; // "限高2M車輛", "高6尺"
    const [, h1, u1, h2, u2] = m;
    const ends = [toMetres(Number(h1), u1, u2)];
    if (h2 !== undefined) ends.push(toMetres(Number(h2), u2, u1));
    if (ends.every((h) => h >= MIN_HEIGHT && h <= MAX_HEIGHT)) heights.push(Math.min(...ends));
  }
  if (heights.length) {
    const h = round(Math.min(...heights));
    for (const d of dims) d.h ??= h;
  }
  return dims;
}
