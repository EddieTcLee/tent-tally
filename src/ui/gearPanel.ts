/** ② 裝備 tab: add items, list placed items with their fit status, edit the selected one. */
import type { ItemKind, Plan, Status, Store } from '../api';
import { checkPlan } from '../core/check';
import { genericPresets, KIND_LABELS } from '../core/catalog';
import { addPreset, atItemLimit, ITEM_LIMIT_TEXT } from './actions';
import { autoArrange } from './arrange';
import { h } from './dom';
import { itemSize, STATUS_TEXT } from './format';
import { createItemEditor } from './itemEditor';
import { createPresetPicker, type PickerKind } from './presetPicker';

const KINDS: readonly ItemKind[] = ['tent', 'tarp', 'car', 'table', 'chair', 'person'];
const PICKER_KINDS: readonly ItemKind[] = ['tent', 'tarp', 'car'];
const STATUS_GLYPH: Record<Status, string> = { ok: '✓', warn: '!', error: '✕' };
const CONFIRM_MS = 6000;

export function createGearPanel(store: Store): HTMLElement {
  // --- add -------------------------------------------------------------------------------------
  const picker = createPresetPicker(store, () => {
    const open = picker.openKind();
    for (const [kind, btn] of addButtons) {
      if (PICKER_KINDS.includes(kind)) btn.setAttribute('aria-expanded', String(kind === open));
    }
  });
  const addButtons = new Map(
    KINDS.map((kind) => {
      const btn = h(
        'button',
        {
          class: 'btn add-btn',
          attrs: PICKER_KINDS.includes(kind) ? { 'aria-expanded': 'false', 'aria-controls': 'preset-picker' } : undefined,
          on: { click: () => add(kind, btn) },
        },
        `＋ ${KIND_LABELS[kind]}`,
      );
      return [kind, btn] as const;
    }),
  );
  function add(kind: ItemKind, btn: HTMLButtonElement) {
    if (PICKER_KINDS.includes(kind)) {
      picker.toggle(kind as PickerKind, btn);
      return;
    }
    picker.close();
    const preset = genericPresets(kind)[0];
    if (preset) addPreset(store, preset);
  }
  const limitNote = h('p', { class: 'note is-warn' }, ITEM_LIMIT_TEXT);

  /** At the item limit the add buttons and the picker are off, with the reason next to them. */
  function syncLimit() {
    const full = atItemLimit(store);
    for (const btn of addButtons.values()) btn.disabled = full;
    if (full && picker.openKind()) picker.close();
    limitNote.hidden = !full;
  }

  // --- list ------------------------------------------------------------------------------------
  const list = h('ul', { class: 'item-list', attrs: { 'aria-labelledby': 'items-heading' } });
  const empty = h('p', { class: 'muted small' }, '還沒有裝備，按上面的按鈕加入。');
  const arrangeBtn = h('button', { class: 'btn btn-small', on: { click: () => autoArrange(store) } }, '自動排列');
  let rows = new Map<number, HTMLButtonElement>();

  function renderList(plan: Plan) {
    const { byItem } = checkPlan(plan);
    rows = new Map();
    list.replaceChildren(
      ...plan.items.map((item) => {
        const status = byItem.get(item.id) ?? 'ok';
        const btn = h(
          'button',
          { class: 'item-row', on: { click: () => store.select(store.selectedId() === item.id ? null : item.id) } },
          h(
            'span',
            { class: `dot is-${status}` },
            h('span', { attrs: { 'aria-hidden': 'true' } }, STATUS_GLYPH[status]),
            h('span', { class: 'visually-hidden' }, STATUS_TEXT[status]),
          ),
          h('span', { class: 'item-name' }, item.name || KIND_LABELS[item.kind]),
          h('span', { class: 'item-size' }, `${KIND_LABELS[item.kind]} · ${itemSize(item)}`),
        );
        rows.set(item.id, btn);
        return h('li', null, btn);
      }),
    );
    empty.hidden = plan.items.length > 0;
    clearBtn.disabled = plan.items.length === 0;
    arrangeBtn.disabled = plan.items.length === 0;
    syncLimit();
    markSelected();
  }

  let revealed: number | null = null;
  function markSelected() {
    const id = store.selectedId();
    for (const [itemId, btn] of rows) btn.setAttribute('aria-pressed', String(itemId === id));
    if (id !== revealed && id !== null) rows.get(id)?.scrollIntoView({ block: 'nearest' });
    revealed = id;
  }

  // --- clear all (inline confirm) --------------------------------------------------------------
  let confirmTimer = 0;
  const clearBtn = h('button', { class: 'btn btn-danger-quiet', on: { click: () => askClear(true) } }, '全部清除');
  const confirmYes = h(
    'button',
    {
      class: 'btn btn-danger',
      on: {
        click: () => {
          askClear(false);
          store.clearItems();
        },
      },
    },
    '確定清除',
  );
  const confirmNo = h('button', { class: 'btn', on: { click: () => askClear(false, true) } }, '取消');
  const confirmRow = h('div', { class: 'confirm-row' }, h('span', null, '確定要清除全部裝備？'), confirmYes, confirmNo);
  confirmRow.hidden = true;

  function askClear(open: boolean, refocus = false) {
    window.clearTimeout(confirmTimer);
    clearBtn.hidden = open;
    confirmRow.hidden = !open;
    if (open) {
      confirmNo.focus();
      confirmTimer = window.setTimeout(() => askClear(false), CONFIRM_MS);
    } else if (refocus) {
      clearBtn.focus();
    }
  }

  // --- assemble --------------------------------------------------------------------------------
  const editor = createItemEditor(store);

  renderList(store.get());
  editor.update();
  store.subscribe((plan, change) => {
    if (change === 'transient') return;
    if (change === 'selection') markSelected();
    else renderList(plan);
    if (change !== 'site') editor.update();
  });

  return h(
    'div',
    { class: 'panel' },
    h(
      'section',
      { class: 'panel-section', attrs: { 'aria-labelledby': 'add-heading' } },
      h('h2', { class: 'section-title', attrs: { id: 'add-heading' } }, '加入裝備'),
      h('div', { class: 'add-grid' }, ...addButtons.values()),
      limitNote,
      picker.el,
    ),
    h(
      'section',
      { class: 'panel-section', attrs: { 'aria-labelledby': 'items-heading' } },
      h(
        'div',
        { class: 'section-head' },
        h('h2', { class: 'section-title', attrs: { id: 'items-heading' } }, '已放置'),
        arrangeBtn,
      ),
      empty,
      list,
    ),
    editor.el,
    h('div', { class: 'panel-section clear-row' }, clearBtn, confirmRow),
  );
}
