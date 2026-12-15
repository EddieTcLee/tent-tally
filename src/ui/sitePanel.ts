/** ① 營位 tab: current pitch, campsite search, custom size, guy-line margin. */
import type { Plan, Site, Store, SurfaceType } from '../api';
import { DATA_NOTICE } from '../config';
import { createCampSearch } from './campSearch';
import { numberField, selectField } from './controls';
import { h } from './dom';
import { dateLabel, num, SURFACE_LABELS } from './format';
import { toast } from './toast';

/** Under a rain shelter, with or without a known clear height. */
const isRoofed = (site: Site) => site.roofH !== undefined || site.roofed === true;

export function createSitePanel(store: Store): HTMLElement {
  function commitSite(next: Site) {
    store.setSite(next);
    render(store.get()); // also when nothing changed, to put a rejected edit back on screen
  }

  // --- current pitch ---------------------------------------------------------------------------
  const pitchTitle = h('p', { class: 'pitch-title' });
  const pitchMeta = h('p', { class: 'pitch-meta' });
  const current = h(
    'section',
    { class: 'pitch-card', attrs: { 'aria-labelledby': 'pitch-heading' } },
    h('h2', { class: 'section-title', attrs: { id: 'pitch-heading' } }, '目前營位'),
    pitchTitle,
    pitchMeta,
  );

  // --- campsite search -------------------------------------------------------------------------
  const updated = h('span');
  const search = createCampSearch({
    onPick(camp, zone, dim) {
      commitSite({
        l: dim.l,
        w: dim.w,
        surface: zone.surfaceType,
        roofH: zone.roofed ? dim.h : undefined,
        roofed: zone.roofed || undefined,
        campId: camp.id,
        zoneId: zone.id,
        label: `${camp.name} · ${zone.name}`,
      });
      if (zone.roofed && dim.h === undefined) toast('這個營位有雨棚，但營區沒有公布淨高，可在「自訂尺寸」填入。');
    },
    onManual() {
      custom.scrollIntoView({ block: 'start', behavior: 'smooth' });
      lengthField.input.focus({ preventScroll: true });
      toast('請在「自訂尺寸」輸入營區公告的長寬');
    },
    onLoaded(data) {
      updated.textContent = `資料更新：${dateLabel(data.updatedAt)}`;
    },
  });

  // --- custom size -----------------------------------------------------------------------------
  /** A typed size no longer matches the campsite's pitch, so the link to it is dropped. */
  const setSize = (patch: { l?: number; w?: number }) => {
    const s = store.get().site;
    commitSite({ l: patch.l ?? s.l, w: patch.w ?? s.w, surface: s.surface, roofH: s.roofH, roofed: s.roofed });
  };

  const lengthField = numberField({
    label: '長',
    unit: 'm',
    min: 1,
    max: 60,
    step: 0.1,
    onCommit: (l) => l !== null && setSize({ l }),
  });
  const widthField = numberField({
    label: '寬',
    unit: 'm',
    min: 1,
    max: 60,
    step: 0.1,
    onCommit: (w) => w !== null && setSize({ w }),
  });
  const surface = selectField('地面', Object.entries(SURFACE_LABELS), (value) =>
    commitSite({ ...store.get().site, surface: value as SurfaceType }),
  );

  const roofCheck = h('input', {
    attrs: { type: 'checkbox' },
    on: {
      change: () => {
        // Checked with no height = sheltered, height unknown, until one is typed in.
        if (roofCheck.checked) {
          commitSite({ ...store.get().site, roofed: true });
          heightField.input.focus();
        } else {
          commitSite({ ...store.get().site, roofH: undefined, roofed: undefined });
        }
      },
    },
  });
  const heightField = numberField({
    label: '淨高',
    unit: 'm',
    min: 1.5,
    max: 8,
    step: 0.1,
    optional: true,
    // Emptying the height keeps the shelter, height unknown.
    onCommit: (roofH) => commitSite({ ...store.get().site, roofH: roofH ?? undefined, roofed: true }),
  });
  const roofNote = h('p', { class: 'note is-warn' }, '還不知道雨棚淨高，填入後才能檢查帳篷、天幕和車輛會不會頂到。');

  const custom = h(
    'section',
    { class: 'panel-section', attrs: { 'aria-labelledby': 'custom-heading' } },
    h('h2', { class: 'section-title', attrs: { id: 'custom-heading' } }, '自訂尺寸'),
    h('div', { class: 'field-row' }, lengthField.el, widthField.el, surface.el),
    h(
      'div',
      { class: 'field-row roof-row' },
      h('label', { class: 'check' }, roofCheck, h('span', null, '有雨棚')),
      heightField.el,
    ),
    roofNote,
  );

  // --- guy-line margin -------------------------------------------------------------------------
  const rope = h('input', {
    attrs: { type: 'range', id: 'rope-margin', min: 0, max: 150, step: 10, 'aria-describedby': 'rope-help' },
  });
  const ropeValue = h('output', { attrs: { for: 'rope-margin' } });
  rope.addEventListener('input', () => {
    ropeValue.textContent = `${rope.value} cm`;
  });
  // Commit on release only, so one slide is one undo step.
  rope.addEventListener('change', () => store.setRopeMargin(Number(rope.value) / 100));

  const ropeSection = h(
    'section',
    { class: 'panel-section' },
    h(
      'div',
      { class: 'range-head' },
      h('label', { class: 'section-title', attrs: { for: 'rope-margin' } }, '營繩預留'),
      ropeValue,
    ),
    rope,
    h(
      'p',
      { class: 'muted small', attrs: { id: 'rope-help' } },
      '廠商標示的帳篷尺寸不含營繩與營釘，這裡設定帳篷四周要多留的空間。',
    ),
  );

  const footer = h('footer', { class: 'data-notice' }, h('p', null, DATA_NOTICE), h('p', null, updated));

  // --- sync ------------------------------------------------------------------------------------
  function render(plan: Plan) {
    const site = plan.site;
    const roofed = isRoofed(site);
    const unknown = roofed && site.roofH === undefined;

    pitchTitle.textContent = site.label ?? '自訂營位';
    pitchMeta.textContent = [
      `長 ${num(site.l)} m × 寬 ${num(site.w)} m`,
      SURFACE_LABELS[site.surface],
      site.roofH !== undefined ? `雨棚淨高 ${num(site.roofH)} m` : unknown ? '雨棚（淨高未公布）' : '露天',
    ].join(' · ');

    lengthField.set(site.l);
    widthField.set(site.w);
    surface.select.value = site.surface;
    roofCheck.checked = roofed;
    heightField.set(site.roofH ?? null);
    heightField.input.disabled = !roofed;
    roofNote.hidden = !unknown;

    rope.value = String(Math.round(plan.ropeMargin * 100));
    ropeValue.textContent = `${rope.value} cm`;
    search.syncSite(site);
  }

  render(store.get());
  store.subscribe((plan, change) => {
    if (change === 'site' || change === 'all') render(plan);
  });

  return h('div', { class: 'panel' }, current, search.el, custom, ropeSection, footer);
}
