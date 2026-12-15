/**
 * Campsite browser: search the crawled database, open a camp, pick one of its pitch sizes.
 * All camp / zone strings come from a third-party site and only ever reach the DOM as text.
 */
import type { Camp, CampData, Dim, Site, Zone } from '../api';
import { loadCamps } from '../core/catalog';
import { usableCamps } from './campRecords';
import { fill, h } from './dom';
import { normalise, num, SURFACE_LABELS } from './format';

const MAX_RESULTS = 30;

/** North to south, then the east coast and the islands. */
const CITY_ORDER = [
  '基隆市', '台北市', '新北市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '台中市', '彰化縣', '南投縣', '雲林縣',
  '嘉義市', '嘉義縣', '台南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '台東縣', '澎湖縣', '金門縣', '連江縣',
];

interface CampSearchOptions {
  onPick(camp: Camp, zone: Zone, dim: Dim): void;
  /** The zone has no usable size: the user has to type one. */
  onManual(): void;
  onLoaded(data: CampData): void;
}

export interface CampSearch {
  el: HTMLElement;
  /** Marks the size button matching the current pitch. */
  syncSite(site: Site): void;
}

interface SizeButton {
  btn: HTMLButtonElement;
  campId: string;
  zoneId: string;
  dim: Dim;
}

export function createCampSearch(o: CampSearchOptions): CampSearch {
  const body = h('div', { class: 'camp-body' });
  const el = h(
    'section',
    { class: 'panel-section', attrs: { 'aria-labelledby': 'camp-heading' } },
    h('h2', { class: 'section-title', attrs: { id: 'camp-heading' } }, '從營區挑選'),
    body,
  );

  let camps: Camp[] = [];
  const haystacks = new Map<Camp, string>();
  let sizeButtons: SizeButton[] = [];
  let site: Site | null = null;
  let lastOpened: HTMLButtonElement | null = null;

  const query = h('input', {
    attrs: { type: 'search', id: 'camp-query', placeholder: '營區名稱、縣市、鄉鎮', autocomplete: 'off', enterkeyhint: 'search' },
    on: { input: () => renderResults() },
  });
  const city = h('select', { attrs: { id: 'camp-city' }, on: { change: () => renderResults() } });
  const summary = h('p', { class: 'muted small', attrs: { 'aria-live': 'polite' } });
  const results = h('ul', { class: 'camp-results' });
  const listView = h(
    'div',
    null,
    h(
      'div',
      { class: 'field-row search-row' },
      h('label', { class: 'field grow' }, h('span', { class: 'field-label' }, '搜尋營區'), query),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, '縣市'), city),
    ),
    summary,
    results,
  );

  function load() {
    body.replaceChildren(h('p', { class: 'muted' }, '正在載入營區資料…'));
    loadCamps()
      .then((data) => {
        camps = sortByCity(usableCamps(data.camps));
        haystacks.clear();
        for (const camp of camps) haystacks.set(camp, normalise(`${camp.name} ${camp.city} ${camp.district}`));
        fillCities();
        renderResults();
        body.replaceChildren(listView);
        o.onLoaded(data);
      })
      // Also catches a failure while building the list, so the panel never stays on "loading".
      .catch((err: unknown) => {
        console.error(err);
        body.replaceChildren(
          h('p', { class: 'error-text' }, '營區資料載入失敗，請確認網路連線後再試一次。'),
          h('button', { class: 'btn', on: { click: load } }, '重新載入'),
        );
      });
  }

  function fillCities() {
    const counts = new Map<string, number>();
    for (const camp of camps) if (camp.city) counts.set(camp.city, (counts.get(camp.city) ?? 0) + 1);
    city.replaceChildren(
      h('option', { attrs: { value: '' } }, '全部縣市'),
      ...[...counts].map(([name, n]) => h('option', { attrs: { value: name } }, `${name}（${n}）`)),
    );
  }

  function renderResults() {
    const terms = normalise(query.value).split(/\s+/).filter(Boolean);
    const matches = camps.filter(
      (camp) => (!city.value || camp.city === city.value) && terms.every((t) => haystacks.get(camp)!.includes(t)),
    );
    summary.textContent =
      matches.length === 0
        ? '找不到符合的營區，換個關鍵字試試。'
        : matches.length > MAX_RESULTS
          ? `共 ${matches.length} 個營區，先列出 ${MAX_RESULTS} 個，可再輸入關鍵字縮小範圍。`
          : `共 ${matches.length} 個營區`;
    results.replaceChildren(...matches.slice(0, MAX_RESULTS).map(campRow));
  }

  function campRow(camp: Camp) {
    const pitches = camp.zones.filter((z) => z.kind === 'pitch');
    const sized = pitches.filter((z) => z.dims.length > 0).length;
    const sizeNote =
      pitches.length === 0 ? '僅提供免搭帳' : sized === 0 ? '未公布營位尺寸' : `${sized} / ${pitches.length} 區有尺寸`;
    const btn = h(
      'button',
      { class: 'camp-row', on: { click: () => openCamp(camp, btn) } },
      h('span', { class: 'camp-row-name' }, camp.name),
      h('span', { class: 'camp-row-meta' }, place(camp), h('span', { class: sized ? 'tag' : 'tag is-muted' }, sizeNote)),
    );
    return h('li', null, btn);
  }

  function openCamp(camp: Camp, opener: HTMLButtonElement) {
    lastOpened = opener;
    sizeButtons = [];
    const name = h('h3', { class: 'camp-name', attrs: { tabindex: '-1' } }, camp.name);
    fill(
      body,
      h('button', { class: 'btn btn-quiet back-btn', on: { click: closeCamp } }, '‹ 回到營區列表'),
      name,
      h('p', { class: 'muted small' }, camp.altitude ? `${place(camp)} · ${camp.altitude}` : place(camp)),
      sourceLink(camp),
      h('ul', { class: 'zones' }, ...camp.zones.map((zone) => zoneRow(camp, zone))),
    );
    if (site) syncSite(site);
    name.focus({ preventScroll: true });
    name.scrollIntoView({ block: 'start' });
  }

  function closeCamp() {
    sizeButtons = [];
    body.replaceChildren(listView);
    lastOpened?.focus();
  }

  function zoneRow(camp: Camp, zone: Zone) {
    const meta = [zone.surface || SURFACE_LABELS[zone.surfaceType]];
    if (zone.roofed && !zone.surface.includes('雨棚')) meta.push('有雨棚');
    if (zone.count !== null) meta.push(`${zone.count} ${zone.unit ?? ''}`.trim());

    const li = h(
      'li',
      { class: zone.kind === 'furnished' ? 'zone is-furnished' : 'zone' },
      h('h4', { class: 'zone-name' }, zone.name),
      h('p', { class: 'muted small' }, meta.join(' · ')),
    );

    if (zone.kind === 'furnished') {
      li.append(h('p', { class: 'small' }, '免搭帳，不需規劃'));
    } else if (zone.dims.length > 0) {
      li.append(
        h('div', { class: 'sizes' }, ...zone.dims.map((dim) => sizeButton(camp, zone, dim))),
        h('p', { class: 'muted small' }, `公告尺寸：${zone.sizeRaw}`),
      );
    } else {
      li.append(
        h('p', { class: 'small' }, `尺寸：${zone.sizeRaw || '未提供尺寸'}`),
        h('button', { class: 'btn btn-small', on: { click: () => o.onManual() } }, '自行輸入尺寸'),
      );
    }
    return li;
  }

  function sizeButton(camp: Camp, zone: Zone, dim: Dim) {
    const notes = [dim.label, dim.h !== undefined ? `淨高 ${num(dim.h)} m` : null].filter(Boolean).join(' · ');
    const btn = h(
      'button',
      { class: 'size-btn', attrs: { 'aria-pressed': 'false' }, on: { click: () => o.onPick(camp, zone, dim) } },
      h('span', { class: 'size-main' }, `${num(dim.w)} × ${num(dim.l)} m`),
      notes ? h('span', { class: 'size-note' }, notes) : null,
    );
    sizeButtons.push({ btn, campId: camp.id, zoneId: zone.id, dim });
    return btn;
  }

  function syncSite(next: Site) {
    site = next;
    for (const { btn, campId, zoneId, dim } of sizeButtons) {
      const active = next.campId === campId && next.zoneId === zoneId && near(next.l, dim.l) && near(next.w, dim.w);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  load();
  return { el, syncSite };
}

function place(camp: Camp): string {
  return [camp.city, camp.district].filter(Boolean).join(' ') || '地點未標示';
}

function sourceLink(camp: Camp): HTMLElement | null {
  if (!camp.url.startsWith('https://')) return null;
  return h(
    'a',
    { class: 'source-link', attrs: { href: camp.url, target: '_blank', rel: 'noopener' } },
    camp.hasLayoutMap ? '在露營樂查看（含配置圖）' : '在露營樂查看',
  );
}

function sortByCity(camps: Camp[]): Camp[] {
  const rank = (camp: Camp) => {
    const i = CITY_ORDER.indexOf(normalise(camp.city));
    return i === -1 ? CITY_ORDER.length : i;
  };
  return [...camps].sort((a, b) => rank(a) - rank(b));
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}
