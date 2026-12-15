/**
 * Crawl campsite pitch sizes from 露營樂 (easycamp.com.tw).
 *
 *   npm run crawl            fetch (politely, with a local cache) and rebuild the data file
 *   npm run crawl:offline    rebuild from the cache only, no network
 *   npm run crawl -- --force ignore cache age and refetch everything
 *
 * Only campsite pages listed in the public sitemap are read; robots.txt allows them.
 * Images are never downloaded: the app links back to the source page instead.
 */
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { classifyKind, classifySurface, naturalCompare, zoneDims } from './classify';
import type { Camp, CampData, Zone } from '../src/shared/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, '.cache', 'easycamp');
const OUT_FILE = path.join(ROOT, 'public', 'data', 'campsites.json');
const BASE = 'https://www.easycamp.com.tw';
const USER_AGENT = 'Mozilla/5.0 (compatible; pitch-size-crawler/0.1)';
const DELAY_MS = 1500;
const CACHE_MAX_AGE_MS = 6 * 24 * 3600 * 1000;
const FETCH_TIMEOUT_MS = 20_000;
const FETCH_ATTEMPTS = 3;
/** Wait before retry n (1-based): 5 s, then 15 s. */
const RETRY_BACKOFF_MS = [5_000, 15_000];
/** A new crawl may not have fewer sized pitch zones than this share of the previous data file's. */
const MIN_SIZED_PITCH_RATIO = 0.8;

const args = new Set(process.argv.slice(2));
const OFFLINE = args.has('--offline');
const FORCE = args.has('--force');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * GET with a per-request timeout, retried on timeouts, network errors, 429 and 5xx. Other HTTP
 * errors (404, 403 …) are not going to change on a retry and fail at once.
 */
async function fetchText(url: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'zh-TW' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new HttpError(res.status, `${res.status} ${res.statusText} for ${url}`);
      return await res.text();
    } catch (err) {
      const status = err instanceof HttpError ? err.status : null;
      const transient = status === null || status === 429 || status >= 500;
      if (!transient || attempt >= FETCH_ATTEMPTS) {
        throw new Error(`${(err as Error).message}${attempt > 1 ? ` (after ${attempt} attempts)` : ''}`);
      }
      const wait = RETRY_BACKOFF_MS[attempt - 1] ?? RETRY_BACKOFF_MS.at(-1)!;
      console.warn(`  ${url}: ${(err as Error).message}; retrying in ${wait / 1000} s`);
      await sleep(wait);
    }
  }
}

async function cached(name: string, url: string): Promise<string | null> {
  const file = path.join(CACHE_DIR, name);
  if (existsSync(file)) {
    const fresh = Date.now() - (await stat(file)).mtimeMs < CACHE_MAX_AGE_MS;
    if (OFFLINE || (fresh && !FORCE)) return readFile(file, 'utf8');
  }
  if (OFFLINE) return null;
  const text = await fetchText(url);
  await writeFile(file, text, 'utf8');
  await sleep(DELAY_MS);
  return text;
}

function parseCamp(id: string, html: string): Camp | null {
  const $ = cheerio.load(html);

  let ld: any = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text());
      if (data?.['@type'] === 'Campground') ld = data;
    } catch {
      /* malformed block: fall back to the visible page */
    }
  });

  const name = (ld?.name ?? $('#crumbs_1').attr('data-crumb') ?? '').trim();
  if (!name) return null;

  const amenities: string[] = (ld?.amenityFeature ?? []).map((a: any) => String(a?.name ?? ''));
  const altitude = amenities.find((a) => a.startsWith('海拔'))?.replace(/^海拔\s*-\s*/, '');
  const features = amenities.filter((a) => a.startsWith('營區特色')).map((a) => a.replace(/^營區特色\s*-\s*/, ''));

  const zones: Zone[] = [];
  const table = $('table')
    .filter((_, t) => $(t).find('th').toArray().some((th) => $(th).text().trim() === '尺寸'))
    .first();
  table.find('tbody tr').each((_, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 4) return;
    const cell = (i: number) => $(tds[i]).text().replace(/\s+/g, ' ').trim();
    const zoneName = cell(0);
    if (!zoneName) return;
    const href = $(tds[0]).find('a').attr('href') ?? '';
    const zoneId = /\/(\d+)\s*$/.exec(href)?.[1] ?? String(zones.length + 1);
    const surface = cell(1);
    const sizeRaw = cell(2);
    const countMatch = /^(\d+)\s*(\S+)?/.exec(cell(3));
    const count = countMatch ? Number(countMatch[1]) : null;
    const unit = countMatch?.[2] ?? null;
    const kind = classifyKind(zoneName, surface, sizeRaw, unit);
    zones.push({
      id: zoneId,
      name: zoneName,
      surface,
      ...classifySurface(surface, zoneName),
      kind,
      sizeRaw,
      dims: zoneDims(sizeRaw),
      count,
      unit,
    });
  });

  // The site lists a camp's zones in an order that changes between requests; sort so that
  // an unchanged camp produces an identical file (and no spurious weekly pull request).
  zones.sort((x, y) => naturalCompare(x.name, y.name) || naturalCompare(x.id, y.id));

  const lat = Number(ld?.geo?.latitude);
  const lng = Number(ld?.geo?.longitude);
  const hasGeo = Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0;

  return {
    id: `easycamp-${id}`,
    source: 'easycamp',
    name,
    city: String(ld?.address?.addressRegion ?? '').trim(),
    district: String(ld?.address?.addressLocality ?? '').trim(),
    ...(hasGeo ? { lat, lng } : {}),
    ...(altitude ? { altitude } : {}),
    features,
    url: `${BASE}/Store_${id}.html`,
    hasLayoutMap: $('img[src*="deploy_pic"]').length > 0,
    zones,
  };
}

function report(camps: Camp[]) {
  const zones = camps.flatMap((c) => c.zones);
  const pitches = zones.filter((z) => z.kind === 'pitch');
  const parsed = pitches.filter((z) => z.dims.length > 0);
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(0)}%` : '-');
  console.log('\n=== Coverage ===');
  console.log(`camps:                 ${camps.length}`);
  console.log(`camps with >=1 sized pitch zone: ${camps.filter((c) => c.zones.some((z) => z.kind === 'pitch' && z.dims.length)).length}`);
  console.log(`camps with coordinates: ${camps.filter((c) => c.lat !== undefined).length}`);
  console.log(`camps with layout map:  ${camps.filter((c) => c.hasLayoutMap).length}`);
  console.log(`zones:                 ${zones.length} (pitch ${pitches.length}, furnished ${zones.length - pitches.length})`);
  console.log(`pitch zones with parsed size: ${parsed.length} / ${pitches.length} (${pct(parsed.length, pitches.length)})`);
  console.log(`  …with clear height:  ${parsed.filter((z) => z.dims.some((d) => d.h)).length}`);

  if (args.has('--unparsed')) {
    console.log('\n=== Pitch zones whose size text has digits but did not parse ===');
    for (const c of camps) {
      for (const z of c.zones) {
        if (z.kind === 'pitch' && z.dims.length === 0 && /\d/.test(z.sizeRaw)) console.log(`${c.id} | ${z.name} | ${z.sizeRaw}`);
      }
    }
  }
  if (args.has('--raw')) {
    console.log('\n=== All distinct size texts ===');
    const seen = new Map<string, string>();
    for (const z of zones) seen.set(z.sizeRaw, `${z.kind} ${JSON.stringify(z.dims)}`);
    for (const [raw, out] of [...seen].sort()) console.log(`${JSON.stringify(raw)} -> ${out}`);
  }
}

async function main() {
  await mkdir(CACHE_DIR, { recursive: true });
  await mkdir(path.dirname(OUT_FILE), { recursive: true });

  const sitemap = await cached('sitemap.xml', `${BASE}/sitemap.xml`);
  if (!sitemap) throw new Error('No cached sitemap; run once without --offline.');
  const ids = [...new Set([...sitemap.matchAll(/\/Store_(\d+)\.html/g)].map((m) => m[1]))].sort((a, b) => Number(a) - Number(b));
  console.log(`${ids.length} campsite pages in sitemap${OFFLINE ? ' (offline)' : ''}`);

  const camps: Camp[] = [];
  /** Pages that could not be read at all (after retries); any one of these aborts the run. */
  const unreachable: string[] = [];
  /** Pages that were read but yielded no campsite; tolerated up to the 80% guard below. */
  const unparsed: string[] = [];
  let closed = 0;
  for (const [i, id] of ids.entries()) {
    let html: string | null;
    try {
      html = await cached(`Store_${id}.html`, `${BASE}/Store_${id}.html`);
    } catch (err) {
      unreachable.push(`${id}: ${(err as Error).message}`);
      continue;
    }
    if (!html) {
      unreachable.push(`${id}: not in cache`);
      continue;
    }
    if (html.includes('已關閉資訊顯示')) {
      closed += 1; // still in the sitemap, but the campsite has taken its page down
      continue;
    }
    try {
      const camp = parseCamp(id, html);
      if (camp) camps.push(camp);
      else unparsed.push(`${id}: no campsite name found`);
    } catch (err) {
      unparsed.push(`${id}: ${(err as Error).message}`);
    }
    if ((i + 1) % 20 === 0) console.log(`  ${i + 1}/${ids.length}`);
  }

  // Refuse to overwrite good data with a partial or broken crawl. Leaving a campsite out because
  // its page had a bad moment would delete it from the app, so any unreadable page aborts.
  if (unreachable.length) {
    abort(`${unreachable.length} page(s) could not be read`, unreachable);
  }
  // Site redesign, blocked IP, …: most pages load but don't parse.
  if (camps.length < (ids.length - closed) * 0.8) {
    abort(`Only ${camps.length}/${ids.length - closed} open pages parsed`, unparsed);
  }

  const prev = existsSync(OUT_FILE) ? (JSON.parse(await readFile(OUT_FILE, 'utf8')) as CampData) : null;
  // A redesign of the size table leaves names intact but loses the sizes: compare with last time.
  if (prev) {
    const before = sizedPitchZones(prev.camps);
    const now = sizedPitchZones(camps);
    if (now < before * MIN_SIZED_PITCH_RATIO) {
      abort(`Only ${now} pitch zones with a parsed size, down from ${before} in the current data file`, unparsed);
    }
  }

  let updatedAt = new Date().toISOString().slice(0, 10);
  if (prev && JSON.stringify(prev.camps) === JSON.stringify(camps)) updatedAt = prev.updatedAt; // no content change -> no diff
  const data: CampData = {
    updatedAt,
    sources: [{ id: 'easycamp', name: '露營樂 Easycamp', url: BASE }],
    camps,
  };
  await writeFile(OUT_FILE, JSON.stringify(data, null, 1) + '\n', 'utf8');
  console.log(`wrote ${path.relative(ROOT, OUT_FILE)}`);
  if (closed) console.log(`${closed} page(s) closed by the campsite, skipped`);
  if (unparsed.length) {
    console.log(`\n${unparsed.length} page(s) without a campsite, skipped:`);
    unparsed.forEach((f) => console.log('  ' + f));
  }
  report(camps);
}

function sizedPitchZones(camps: Camp[]): number {
  return camps.flatMap((c) => c.zones).filter((z) => z.kind === 'pitch' && z.dims.length > 0).length;
}

/** Stops with a non-zero exit code before anything is written. */
function abort(reason: string, details: string[]): never {
  console.error(`${reason}; data file left untouched.`);
  details.slice(0, 20).forEach((d) => console.error('  ' + d));
  if (details.length > 20) console.error(`  … and ${details.length - 20} more`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
