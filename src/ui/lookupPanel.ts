/**
 * ③ 查帳 tab: which campsite pitches fit all the gear in the plan, and planning on one in a tap.
 *
 * The lookup runs on the main thread, so it only runs while this tab is actually on screen (selected,
 * and on phones the sheet open), and only again when something it depends on changed (see gearKey);
 * applying a match moves items but changes nothing. It never runs inside a store notification: a change
 * marks the results out of date (計算中…) and the lookup follows once changes pause and the 3D view
 * has repainted. Camp lists are built collapsed and a page at a time, so a plan that fits hundreds of
 * zones stays light.
 */
import type { Dim, Plan, Site, Store, ZoneMatch } from '../api';
import { DATA_NOTICE } from '../config';
import { ropeReserveApplies } from '../core/check';
import { findFittingZones } from '../core/lookup';
import { applyArrangement } from './arrange';
import { type CampList, isPickedDim, loadCampList } from './campRecords';
import { sourceLink } from './campSearch';
import { selectField } from './controls';
import { deferAfterPaint } from './deferred';
import { fill, h } from './dom';
import { campPlace, dimSize, num, zoneFacts } from './format';
import {
  breakdownLine,
  type CampGroup,
  campNote,
  cityOptions,
  filteredLine,
  gearKey,
  gearSummary,
  groupMatches,
  headline,
  type LookupSort,
  lookupView,
  sizedZoneCount,
  viewMatches,
  type ZoneGroup,
} from './lookupResults';
import { toast } from './toast';

const PAGE = 30;
/** Quiet time after a change before the lookup runs, so a burst of edits (or held-down undo) runs it once. */
const CHANGE_QUIET_MS = 150;

const SORTS: readonly (readonly [LookupSort, string])[] = [
  ['region', '依地區'],
  ['roomy', '最寬裕優先'],
];

export interface LookupNav {
  showGear(): void;
  /** Gets the sheet out of the way on phones so the applied plan can be seen. */
  revealStage(): void;
}

export interface LookupPanel {
  el: HTMLElement;
  /** The sidebar reports whether the panel is on screen; the lookup runs only while it is. */
  setShown(shown: boolean): void;
}

interface Result {
  key: string;
  matches: ZoneMatch[];
  /** Grouped without filters, for the headline. */
  all: CampGroup[];
  /** A guy-line margin was reserved; without one every fit is 'full'. */
  ropeChecked: boolean;
}

/** A rendered camp row and the marks that follow the current pitch. */
interface CampRow {
  group: CampGroup;
  toggle: HTMLButtonElement;
  tag: HTMLElement;
  matchButtons: { btn: HTMLButtonElement; action: HTMLElement; match: ZoneMatch }[];
}

export function createLookupPanel(store: Store, nav: LookupNav): LookupPanel {
  // --- intro and gear summary ------------------------------------------------------------------
  const gearText = h('p', { class: 'lookup-gear-text' });
  const gearCard = h(
    'div',
    { class: 'lookup-gear' },
    gearText,
    h('button', { class: 'btn btn-small', on: { click: () => nav.showGear() } }, '調整裝備'),
  );
  const intro = h(
    'section',
    { class: 'panel-section', attrs: { 'aria-labelledby': 'lookup-heading' } },
    h('h2', { class: 'section-title', attrs: { id: 'lookup-heading' } }, '我的裝備，哪些營位放得下？'),
    h(
      'p',
      { class: 'muted small' },
      '用「裝備」裡目前的全部物品（帳篷、天幕、車輛和桌椅等）加上營繩預留，逐一試排營區資料裡有公布尺寸的營位。',
    ),
    gearCard,
  );

  const emptyView = h(
    'div',
    { class: 'lookup-empty' },
    h('p', null, '還沒有裝備。先在「裝備」加入你的帳篷，這裡就會列出放得下的營位。'),
    h('button', { class: 'btn', on: { click: () => nav.showGear() } }, '前往裝備'),
  );

  // --- results ---------------------------------------------------------------------------------
  const headlineText = h('p', { class: 'lookup-headline' });
  const breakdownText = h('p', { class: 'lookup-breakdown small' });
  const subText = h('p', { class: 'muted small' });
  const city = selectField('縣市', [], () => renderList());
  const sort = selectField('排序', SORTS, () => renderList());
  const fullOnly = h('input', { attrs: { type: 'checkbox' }, on: { change: () => renderList() } });
  /** Hidden when no guy-line margin was reserved: every fit is then 'full' and the filter does nothing. */
  const fullOnlyField = h('label', { class: 'check' }, fullOnly, h('span', null, '含營繩也放得下'));
  const filters = h('div', { class: 'lookup-filters' }, h('div', { class: 'field-row' }, city.el, sort.el), fullOnlyField);
  const list = h('ul', { class: 'lookup-camps' });
  const more = h('button', { class: 'btn', on: { click: showMore } });
  const resultsView = h(
    'div',
    { class: 'lookup-results' },
    h('div', { attrs: { 'aria-live': 'polite' } }, headlineText, breakdownText, subText),
    filters,
    list,
    more,
  );

  // --- other states ----------------------------------------------------------------------------
  const loadingView = h('p', { class: 'muted' }, '正在載入營區資料…');
  const computingView = h('p', { class: 'muted lookup-computing' }, '計算中…');
  const loadErrorView = h(
    'div',
    null,
    h('p', { class: 'error-text' }, '營區資料載入失敗，請確認網路連線後再試一次。'),
    h(
      'button',
      {
        class: 'btn',
        on: {
          click: () => {
            loadFailed = false;
            update(0);
          },
        },
      },
      '重新載入',
    ),
  );
  const lookupErrorView = h('p', { class: 'error-text' }, '查帳時發生錯誤，請稍後再試。');

  const body = h('div', { class: 'lookup-body' });
  const footer = h(
    'footer',
    { class: 'data-notice' },
    h('p', null, DATA_NOTICE),
    h(
      'p',
      null,
      '有些尺寸是單一帳位，有些是整區共用（標「全區尺寸」，多為包區）。找不到排法的營位不會列出，很剛好的情況可能被漏掉，出發前請向營區確認。',
    ),
  );

  // --- state -----------------------------------------------------------------------------------
  /** The tab is selected and, on phones, the sheet is open. */
  let shown = false;
  let camps: CampList | null = null;
  let loading = false;
  /** Set by a failed load; cleared by 重新載入 or by the tab being shown again. */
  let loadFailed = false;
  let result: Result | null = null;
  /** gearKey() whose lookup threw, so it isn't retried on every change. */
  let errorKey: string | null = null;
  /** The filtered, sorted groups; `rows` holds the ones rendered so far. */
  let view: CampGroup[] = [];
  let rows: CampRow[] = [];
  let rowSeq = 0;
  const lookupLater = deferAfterPaint(compute);

  /**
   * Brings the panel in step with the plan. Cheap: it never runs the lookup itself (it is called from
   * store notifications, ahead of the 3D stage). When the results are out of date it shows 計算中…
   * and leaves the lookup to `compute`, after `delay` ms of quiet and a repaint.
   */
  function update(delay: number) {
    if (!shown) return;
    const plan = store.get();
    renderGear(plan);
    const state = lookupView({
      hasItems: plan.items.length > 0,
      loaded: camps !== null,
      loadFailed,
      key: gearKey(plan),
      resultKey: result?.key ?? null,
      errorKey,
    });
    if (state !== 'computing') lookupLater.cancel();
    switch (state) {
      case 'empty':
        return setBody(emptyView);
      case 'loading':
        load();
        return setBody(loadingView);
      case 'load-error':
        return setBody(loadErrorView);
      case 'lookup-error':
        return setBody(lookupErrorView);
      case 'computing':
        setBody(computingView);
        return lookupLater.schedule(delay);
      case 'results':
        setBody(resultsView);
        return markCurrent(plan.site);
    }
  }

  function compute() {
    if (!shown || !camps) return;
    const plan = store.get();
    const key = gearKey(plan);
    if (plan.items.length > 0 && result?.key !== key && errorKey !== key) {
      try {
        const matches = findFittingZones(camps.camps, plan.items, plan.ropeMargin);
        result = { key, matches, all: groupMatches(matches), ropeChecked: ropeReserveApplies(plan.items, plan.ropeMargin) };
        errorKey = null;
        renderList();
      } catch (err) {
        console.error(err);
        errorKey = key;
      }
    }
    update(0);
  }

  function setBody(content: HTMLElement) {
    if (body.firstChild !== content) body.replaceChildren(content);
  }

  function load() {
    if (loading) return;
    loading = true;
    loadCampList()
      .then(
        (list) => {
          camps = list;
        },
        (err: unknown) => {
          console.error(err);
          loadFailed = true;
        },
      )
      .finally(() => {
        loading = false;
        // Decides between results, the error and the empty-plan view (which wins if the plan was emptied).
        update(0);
      });
  }

  function renderGear(plan: Plan) {
    gearCard.hidden = plan.items.length === 0;
    const rope = plan.ropeMargin > 0 ? `營繩預留 ${Math.round(plan.ropeMargin * 100)} cm` : '不預留營繩';
    // Each part stays on one line; the line breaks between parts.
    const parts = [...gearSummary(plan.items), rope].map((part) => h('span', null, part));
    fill(gearText, ...parts.flatMap((part, i) => (i === 0 ? [part] : [' · ', part])));
  }

  function renderList() {
    if (!result || !camps) return;
    const selected = city.select.value;
    fullOnlyField.hidden = !result.ropeChecked;
    const onlyFull = result.ropeChecked && fullOnly.checked;
    const options = cityOptions(result.matches, onlyFull, selected);
    city.select.replaceChildren(...options.map(([value, text]) => h('option', { attrs: { value } }, text)));
    city.select.value = selected;

    view = viewMatches(result.matches, { city: selected, fullOnly: onlyFull, sort: sort.select.value as LookupSort });
    headlineText.textContent = headline(result.all, sizedZoneCount(camps.camps));
    const breakdown = breakdownLine(result.all, result.ropeChecked);
    breakdownText.textContent = breakdown ?? '';
    breakdownText.hidden = breakdown === null;
    const none = result.matches.length === 0;
    const sub = none ? '可以試著調小營繩預留，或先拿掉不一定要帶的裝備。' : filteredLine(result.all, view);
    subText.textContent = sub ?? '';
    subText.hidden = sub === null;
    filters.hidden = none;

    rows = [];
    list.replaceChildren();
    appendPage();
  }

  function appendPage() {
    const from = rows.length;
    list.append(...view.slice(from, from + PAGE).map(campItem));
    const left = view.length - rows.length;
    more.hidden = left <= 0;
    more.textContent = `顯示更多（還有 ${left} 個營區）`;
    markCurrent(store.get().site);
  }

  function showMore() {
    const firstNew = rows.length;
    appendPage();
    rows[firstNew]?.toggle.focus();
  }

  function campItem(group: CampGroup): HTMLLIElement {
    const { camp, zones } = group;
    const tag = h('span', { class: 'tag' }, '目前營位');
    const note = campNote(group);
    const panelId = `lookup-camp-${++rowSeq}`;
    const detail = h('div', { class: 'lookup-camp-detail', attrs: { id: panelId, hidden: true } });
    const toggle = h(
      'button',
      {
        class: 'camp-row lookup-camp-row',
        attrs: { 'aria-expanded': 'false', 'aria-controls': panelId },
        on: {
          click: () => {
            const open = detail.hidden;
            // Built on first open only: most rows are never opened.
            if (open && !detail.firstChild) {
              detail.append(sourceLink(camp) ?? '', h('ul', { class: 'zones' }, ...zones.map((z) => zoneItem(z, row))));
              markCurrent(store.get().site);
            }
            detail.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
            if (open) toggle.scrollIntoView({ block: 'start', behavior: 'smooth' });
          },
        },
      },
      h('span', { class: 'camp-row-name' }, camp.name),
      h(
        'span',
        { class: 'camp-row-meta' },
        campPlace(camp),
        h('span', null, `${zones.length} 區放得下`),
        note ? h('span', { class: 'tag is-warn' }, note) : null,
        tag,
      ),
    );
    const row: CampRow = { group, toggle, tag, matchButtons: [] };
    rows.push(row);
    return h('li', { class: 'lookup-camp' }, toggle, detail);
  }

  function zoneItem({ zone, matches }: ZoneGroup, row: CampRow): HTMLLIElement {
    return h(
      'li',
      { class: 'zone' },
      h('h4', { class: 'zone-name' }, zone.name),
      h('p', { class: 'muted small' }, zoneFacts(zone)),
      h('div', { class: 'lookup-matches' }, ...matches.map((m) => matchButton(m, row))),
    );
  }

  function matchButton(match: ZoneMatch, row: CampRow): HTMLButtonElement {
    const { dim } = match;
    const action = h('span', { class: 'match-action' });
    const btn = h(
      'button',
      { class: 'match-btn', attrs: { 'aria-pressed': 'false' }, on: { click: () => apply(match) } },
      h('span', { class: 'size-main' }, [dimSize(dim), ...dimNotes(dim)].join(' · ')),
      h(
        'span',
        { class: 'match-tags' },
        match.arrangement.fit === 'full'
          ? h('span', { class: 'tag' }, '放得下')
          : h('span', { class: 'tag is-warn' }, '帳體放得下・營繩超出'),
        match.roofUnknown ? h('span', { class: 'tag is-warn' }, '雨棚淨高未公布') : null,
        dim.whole ? h('span', { class: 'tag is-muted' }, '全區尺寸') : null,
      ),
      action,
    );
    row.matchButtons.push({ btn, action, match });
    return btn;
  }

  function apply(match: ZoneMatch) {
    applyArrangement(store, match.arrangement.placements, match.site);
    toast(`已套用「${match.camp.name} · ${match.zone.name}」並自動排好，按「復原」可回到原本的配置`, { duration: 5000 });
    nav.revealStage();
  }

  function markCurrent(site: Site) {
    const picked = (m: ZoneMatch) => isPickedDim(site, m.camp.id, m.zone.id, m.dim);
    for (const row of rows) {
      row.tag.hidden = !row.group.zones.some((z) => z.matches.some(picked));
      for (const { btn, action, match } of row.matchButtons) {
        const current = picked(match);
        btn.setAttribute('aria-pressed', String(current));
        action.textContent = current ? '目前營位' : '套用並排好';
      }
    }
  }

  store.subscribe((_plan, change) => {
    if (change === 'items' || change === 'all' || change === 'site') update(CHANGE_QUIET_MS);
  });

  return {
    el: h('div', { class: 'panel' }, intro, body, footer),
    setShown(next) {
      if (next === shown) return;
      shown = next;
      if (!shown) return lookupLater.cancel();
      // Shown again: a failed load gets another try.
      loadFailed = false;
      update(0);
    },
  };
}

/** The footprint's own label (棧板, 全區 …) and clear height, as in the 營位 tab. */
function dimNotes(dim: Dim): string[] {
  return [dim.label, dim.h !== undefined ? `淨高 ${num(dim.h)} m` : undefined].filter((s): s is string => !!s);
}
