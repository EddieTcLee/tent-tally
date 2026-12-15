/**
 * The panel container: a left sidebar on desktop, a bottom sheet on phones. The sheet opens and
 * closes with its toggle button, by tapping a tab, or by swiping its header up / down.
 */
import { h, icon, ICONS } from './dom';

export interface Tab {
  id: string;
  label: string;
  panel: HTMLElement;
  /**
   * Called when the panel comes on screen or leaves it, for panels that only work while visible:
   * on tab switches, when the phone sheet opens or closes, and when the layout changes between the
   * phone sheet and the desktop sidebar (which is always open).
   */
  onToggle?(shown: boolean): void;
}

export interface Sidebar {
  el: HTMLElement;
  /** Switches to a tab and opens the sheet. */
  show(id: string): void;
  /** On phones, closes the sheet so the 3D view gets the whole screen; nothing on desktop. */
  revealStage(): void;
}

const SWIPE_PX = 24;
const desktop = matchMedia('(min-width: 900px)');

export function createSidebar(tabs: readonly Tab[]): Sidebar {
  const tabButtons = tabs.map((tab) =>
    h(
      'button',
      {
        class: 'tab',
        attrs: { role: 'tab', id: `tab-${tab.id}`, 'aria-controls': `panel-${tab.id}` },
        on: { click: () => show(tab.id) },
      },
      tab.label,
    ),
  );
  const panels = tabs.map((tab) =>
    h(
      'div',
      // Hidden until select(), which then reports the first tab as shown.
      { class: 'tabpanel', attrs: { role: 'tabpanel', id: `panel-${tab.id}`, 'aria-labelledby': `tab-${tab.id}`, hidden: true } },
      tab.panel,
    ),
  );

  function select(id: string, focus = false) {
    let switched = false;
    tabs.forEach((tab, i) => {
      const active = tab.id === id;
      const changed = panels[i].hidden === active;
      tabButtons[i].setAttribute('aria-selected', String(active));
      tabButtons[i].tabIndex = active ? 0 : -1;
      panels[i].hidden = !active;
      if (active && focus) tabButtons[i].focus();
      switched ||= changed;
    });
    if (switched) body.scrollTop = scrollTop = 0;
    syncVisibility();
  }

  /** What each panel last reported through onToggle. */
  const onScreen = tabs.map(() => false);
  function syncVisibility() {
    const open = desktop.matches || sheet.classList.contains('is-open');
    tabs.forEach((tab, i) => {
      const visible = open && !panels[i].hidden;
      if (visible === onScreen[i]) return;
      onScreen[i] = visible;
      tab.onToggle?.(visible);
    });
  }
  desktop.addEventListener('change', () => syncVisibility());

  function show(id: string) {
    select(id);
    setOpen(true);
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

  // A closed sheet hides its body, which loses the scroll position; keep it for reopening.
  let scrollTop = 0;
  function setOpen(open: boolean) {
    const wasOpen = sheet.classList.contains('is-open');
    if (wasOpen && !open) scrollTop = body.scrollTop;
    sheet.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open && !wasOpen) body.scrollTop = scrollTop;
    syncVisibility();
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

  show(tabs[0].id);
  return {
    el: sheet,
    show,
    revealStage: () => {
      if (!desktop.matches) setOpen(false);
    },
  };
}
