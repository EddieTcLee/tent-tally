/** App title, undo / redo, view preset, share and image export. */
import type { Stage, Store, ViewPreset } from '../api';
import { APP_NAME } from '../config';
import { h, icon, ICONS } from './dom';
import { saveImage, sharePlan } from './share';

const VIEWS: readonly [ViewPreset, string][] = [
  ['top', '俯視'],
  ['iso', '斜視'],
];

/** `stage` is null when 3D could not start; view and image controls are then disabled. */
export function createTopbar(store: Store, stage: Stage | null): HTMLElement {
  const undo = h(
    'button',
    { class: 'icon-btn', attrs: { 'aria-label': '復原', title: '復原（Ctrl/⌘+Z）' }, on: { click: () => store.undo() } },
    icon(ICONS.undo),
  );
  const redo = h(
    'button',
    { class: 'icon-btn', attrs: { 'aria-label': '重做', title: '重做（Ctrl/⌘+Shift+Z）' }, on: { click: () => store.redo() } },
    icon(ICONS.redo),
  );

  const viewButtons = VIEWS.map(([view, label]) =>
    h('button', { attrs: { 'data-view': view, disabled: !stage }, on: { click: () => setView(view) } }, label),
  );
  const setView = (view: ViewPreset) => {
    stage?.setView(view);
    for (const btn of viewButtons) btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
  };
  setView('iso');

  const share = h('button', { class: 'tool-btn', on: { click: () => void sharePlan(store) } }, '分享');
  const image = h(
    'button',
    {
      class: 'tool-btn',
      attrs: { disabled: !stage },
      on: {
        click: async () => {
          if (!stage) return;
          image.disabled = true;
          await saveImage(stage);
          image.disabled = false;
        },
      },
    },
    '存圖',
  );

  const syncHistory = () => {
    undo.disabled = !store.canUndo();
    redo.disabled = !store.canRedo();
  };
  syncHistory();
  store.subscribe((_plan, change) => {
    if (change !== 'selection') syncHistory();
  });

  return h(
    'header',
    { class: 'topbar' },
    h('h1', { class: 'brand' }, APP_NAME),
    h(
      'div',
      { class: 'toolbar', attrs: { role: 'group', 'aria-label': '工具列' } },
      undo,
      redo,
      h('div', { class: 'segmented', attrs: { role: 'group', 'aria-label': '視角' } }, ...viewButtons),
      share,
      image,
    ),
  );
}
