import './style.css';
import type { Stage, Store } from './api';
import { PAGE_TITLE } from './config';
import { loadSavedPlan, savePlan } from './core/persist';
import { createStore } from './core/store';
import { createStage } from './scene/stage';
import { h } from './ui/dom';
import { createGearPanel } from './ui/gearPanel';
import { createLookupPanel } from './ui/lookupPanel';
import { installKeyboard } from './ui/keyboard';
import { createSelectionBar } from './ui/selectionBar';
import { createSidebar } from './ui/sidebar';
import { createSitePanel } from './ui/sitePanel';
import { LINK_MESSAGES, type LinkResult, openAtStartUp, openShareHash } from './ui/startup';
import { createStatusCard } from './ui/statusCard';
import { toast } from './ui/toast';
import { createTopbar } from './ui/topbar';

const AUTOSAVE_MS = 500;

/** Drops a `#p=…` hash once it has been read, so a reload shows the autosaved plan instead. */
function dropHash(result: LinkResult): LinkResult {
  if (result !== 'none') history.replaceState(null, '', location.pathname + location.search);
  return result;
}

function reportShareLink(result: LinkResult): void {
  if (result !== 'none') toast(LINK_MESSAGES[result]);
}

function installAutosave(store: Store): void {
  let timer: number | undefined;
  const flush = () => {
    if (timer === undefined) return;
    window.clearTimeout(timer);
    timer = undefined;
    savePlan(store);
  };
  store.subscribe((_plan, change) => {
    if (change === 'transient' || change === 'selection') return;
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, AUTOSAVE_MS);
  });
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

function main(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app is missing from index.html');
  document.title = PAGE_TITLE;

  const store = createStore();
  // Nothing is saved here: the stored plan stays the user's own until they edit.
  const linkResult = dropHash(openAtStartUp(store, location.hash, loadSavedPlan));

  // Lay out the whole page before the stage starts, so it first frames the pitch for the view's
  // real size. The top bar needs the stage, so a same-sized placeholder stands in for it.
  const stageEl = h('div', { class: 'stage' });
  const viewport = h(
    'main',
    { class: 'viewport', attrs: { 'aria-label': '3D 配置畫面' } },
    stageEl,
    h('div', { class: 'overlay' }, createStatusCard(store), createSelectionBar(store)),
  );
  const topbarSlot = h('header', { class: 'topbar' });
  const lookup = createLookupPanel(store, {
    showGear: () => sidebar.show('gear'),
    revealStage: () => sidebar.revealStage(),
  });
  const sidebar = createSidebar([
    { id: 'site', label: '營位', panel: createSitePanel(store) },
    { id: 'gear', label: '裝備', panel: createGearPanel(store) },
    { id: 'lookup', label: '查帳', panel: lookup.el, onToggle: lookup.setShown },
  ]);
  root.replaceChildren(topbarSlot, viewport, sidebar.el);

  let stage: Stage | null = null;
  try {
    stage = createStage(stageEl, store);
  } catch (err) {
    console.error(err);
    stageEl.append(h('p', { class: 'stage-error' }, '無法顯示 3D 畫面，這個瀏覽器可能不支援 WebGL。'));
  }
  topbarSlot.replaceWith(createTopbar(store, stage));

  installAutosave(store);
  installKeyboard(store);
  reportShareLink(linkResult);
  addEventListener('hashchange', () => reportShareLink(dropHash(openShareHash(store, location.hash, false))));
}

main();
