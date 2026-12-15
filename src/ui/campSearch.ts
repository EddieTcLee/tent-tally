/**
 * Campsite browser: search the crawled database, open a camp, pick one of its pitch sizes.
 * All camp / zone strings come from a third-party site and only ever reach the DOM as text.
 */
import type { Camp, CampData, Dim, Site, Zone } from '../api';
import { isPlannableDim } from '../core/lookup';
import { isPickedDim, loadCampList } from './campRecords';
import { fill, h } from './dom';
import { campPlace, dimSize, normalise, num, zoneFacts } from './format';

const MAX_RESULTS = 30;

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
    loadCampList()
      .then(({ data, camps: list }) => {
        camps = list;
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
      h('span', { class: 'camp-row-meta' }, campPlace(camp), h('span', { class: sized ? 'tag' : 'tag is-muted' }, sizeNote)),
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
      h('p', { class: 'muted small' }, camp.altitude ? `${campPlace(camp)} · ${camp.altitude}` : campPlace(camp)),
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
    const li = h(
      'li',
      { class: zone.kind === 'furnished' ? 'zone is-furnished' : 'zone' },
      h('h4', { class: 'zone-name' }, zone.name),
      h('p', { class: 'muted small' }, zoneFacts(zone)),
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
    // A size the pitch model can't hold would be planned clamped (e.g. a 1.2 m shelter as 1.5 m):
    // shown, but not offered, like the 查帳 tab, which skips it.
    const plannable = isPlannableDim(dim);
    const notes = [dim.label, dim.h !== undefined ? `淨高 ${num(dim.h)} m` : null, plannable ? null : '超出可規劃範圍']
      .filter(Boolean)
      .join(' · ');
    const btn = h(
      'button',
      {
        class: 'size-btn',
        attrs: { 'aria-pressed': 'false', disabled: !plannable },
        on: { click: () => o.onPick(camp, zone, dim) },
      },
      h('span', { class: 'size-main' }, dimSize(dim)),
      notes ? h('span', { class: 'size-note' }, notes) : null,
    );
    sizeButtons.push({ btn, campId: camp.id, zoneId: zone.id, dim });
    return btn;
  }

  function syncSite(next: Site) {
    site = next;
    for (const { btn, campId, zoneId, dim } of sizeButtons) {
      btn.setAttribute('aria-pressed', String(isPickedDim(next, campId, zoneId, dim)));
    }
  }

  load();
  return { el, syncSite };
}

/** Link back to the camp's page on the source site; null unless the URL is https. */
export function sourceLink(camp: Camp): HTMLElement | null {
  if (!camp.url.startsWith('https://')) return null;
  return h(
    'a',
    { class: 'source-link', attrs: { href: camp.url, target: '_blank', rel: 'noopener' } },
    camp.hasLayoutMap ? '在露營樂查看（含配置圖）' : '在露營樂查看',
  );
}
