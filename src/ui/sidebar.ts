/**
 * The panel container: a left sidebar on desktop, a bottom sheet on phones. The sheet opens and
 * closes with its toggle button, by tapping a tab, or by swiping its header up / down.
 */
import { h, icon, ICONS } from './dom';

export interface Tab {
  id: string;
  label: string;
  panel: HTMLElement;
}

const SWIPE_PX = 24;
const desktop = matchMedia('(min-width: 900px)');

export function createSidebar(tabs: readonly Tab[]): HTMLElement {
  const tabButtons = tabs.map((tab) =>
    h(
      'button',
      {
        class: 'tab',
        attrs: { role: 'tab', id: `tab-${tab.id}`, 'aria-controls': `panel-${tab.id}` },
        on: {
          click: () => {
            select(tab.id);
            setOpen(true);
          },
        },
      },
      tab.label,
    ),
  );
  const panels = tabs.map((tab) =>
    h(
      'div',
      { class: 'tabpanel', attrs: { role: 'tabpanel', id: `panel-${tab.id}`, 'aria-labelledby': `tab-${tab.id}` } },
      tab.panel,
    ),
  );

  function select(id: string, focus = false) {
    tabs.forEach((tab, i) => {
      const active = tab.id === id;
      tabButtons[i].setAttribute('aria-selected', String(active));
      tabButtons[i].tabIndex = active ? 0 : -1;
      panels[i].hidden = !active;
      if (active && focus) tabButtons[i].focus();
    });
    body.scrollTop = 0;
  }

  const tablist = h('div', { class: 'tablist', attrs: { role: 'tablist', 'aria-label': '面板' } }, ...tabButtons);
  tablist.addEventListener('keydown', (e) => {
    const current = tabButtons.findIndex((btn) => btn.getAttribute('aria-selected') === 'true');
    const next =
      e.key === 'ArrowRight' ? current + 1 : e.key === 'ArrowLeft' ? current - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? -1 : null;
    if (next === null) return;
    e.preventDefault();
    select(tabs.at(next % tabs.length)!.id, true);
  });

  const toggle = h(
    'button',
    {
      class: 'icon-btn sheet-toggle',
      attrs: { 'aria-controls': 'sheet-body', 'aria-label': '展開或收合面板' },
      on: { click: () => setOpen(!sheet.classList.contains('is-open')) },
    },
    icon(ICONS.chevronUp),
  );

  const head = h(
    'div',
    { class: 'sheet-head' },
    h('span', { class: 'grabber', attrs: { 'aria-hidden': 'true' } }),
    h('div', { class: 'tabs-row' }, tablist, toggle),
  );
  const body = h('div', { class: 'sheet-body', attrs: { id: 'sheet-body' } }, ...panels);
  const sheet = h('aside', { class: 'sheet', attrs: { 'aria-label': '設定面板' } }, head, body);

  function setOpen(open: boolean) {
    sheet.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  }

  let startY: number | null = null;
  let swiped = false;
  head.addEventListener('pointerdown', (e) => {
    startY = e.clientY;
    swiped = false;
  });
  head.addEventListener('pointercancel', () => {
    startY = null;
  });
  head.addEventListener('pointerup', (e) => {
    if (startY === null || desktop.matches) return;
    const dy = e.clientY - startY;
    startY = null;
    swiped = Math.abs(dy) > SWIPE_PX;
    if (swiped) setOpen(dy < 0);
  });
  // A swipe that ends on a tab would otherwise also "click" it and reopen the sheet.
  head.addEventListener(
    'click',
    (e) => {
      if (swiped) e.stopPropagation();
      swiped = false;
    },
    true,
  );

  select(tabs[0].id);
  setOpen(true);
  return sheet;
}
