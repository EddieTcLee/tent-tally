/** Inline chooser for tents, tarps and cars: typical sizes first, then brand products. */
import type { ItemPreset, Store } from '../api';
import { genericPresets, KIND_LABELS, loadBrandPresets } from '../core/catalog';
import { addPreset } from './actions';
import { fill, h } from './dom';
import { capacityLabel, itemSize, normalise } from './format';

export type PickerKind = 'tent' | 'tarp' | 'car';

const MAX_BRAND_RESULTS = 60;

export interface PresetPicker {
  el: HTMLElement;
  openKind(): PickerKind | null;
  toggle(kind: PickerKind, opener: HTMLElement): void;
  close(): void;
}

export function createPresetPicker(store: Store, onToggle: () => void): PresetPicker {
  const el = h('section', { class: 'picker', attrs: { id: 'preset-picker', 'aria-labelledby': 'picker-title' } });
  el.hidden = true;
  let kind: PickerKind | null = null;
  let opener: HTMLElement | null = null;

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); // keeps the global Esc (deselect) from also firing
    close();
  });

  function open(next: PickerKind) {
    kind = next;
    const brandSlot = h('div');
    el.replaceChildren(
      h(
        'div',
        { class: 'picker-head' },
        h('h3', { attrs: { id: 'picker-title' } }, `加入${KIND_LABELS[next]}`),
        h('button', { class: 'btn btn-quiet btn-small', on: { click: close } }, '關閉'),
      ),
      h('h4', { class: 'picker-group' }, '通用尺寸（加入後可再調整）'),
      h('div', { class: 'preset-list' }, ...genericPresets(next).map(presetButton)),
      brandSlot,
    );
    el.hidden = false;
    if (next !== 'car') void fillBrands(next, brandSlot);
    onToggle();
  }

  function close() {
    const hadFocus = el.contains(document.activeElement);
    kind = null;
    el.hidden = true;
    el.replaceChildren();
    if (hadFocus) opener?.focus();
    onToggle();
  }

  function presetButton(preset: ItemPreset) {
    const name = preset.brand && preset.name.startsWith(`${preset.brand} `) ? preset.name.slice(preset.brand.length + 1) : preset.name;
    const meta = [itemSize(preset, true), preset.capacity ? capacityLabel(preset.capacity) : null];
    return h(
      'button',
      {
        class: 'preset',
        on: {
          click: () => {
            close();
            addPreset(store, preset);
          },
        },
      },
      h('span', { class: 'preset-name' }, name),
      h('span', { class: 'preset-meta' }, meta.filter(Boolean).join(' · ')),
      preset.generic ? h('span', { class: 'tag' }, '通用尺寸') : null,
    );
  }

  async function fillBrands(forKind: PickerKind, slot: HTMLElement) {
    slot.append(h('p', { class: 'muted small' }, '正在載入品牌型號…'));
    const presets = (await loadBrandPresets()).filter((p) => p.kind === forKind && !p.generic);
    if (kind !== forKind || !slot.isConnected) return; // picker closed or switched meanwhile
    if (presets.length === 0) {
      slot.remove();
      return;
    }
    const haystacks = new Map(presets.map((p) => [p, normalise(`${p.brand ?? ''} ${p.name} ${p.capacity ?? ''}`)]));
    const query = h('input', {
      attrs: { type: 'search', placeholder: '品牌、型號或人數', autocomplete: 'off', enterkeyhint: 'search' },
      on: { input: () => render() },
    });
    const results = h('div', { class: 'brand-results' });

    function render() {
      const terms = normalise(query.value).split(/\s+/).filter(Boolean);
      const matches = presets.filter((p) => terms.every((t) => haystacks.get(p)!.includes(t)));
      const groups = new Map<string, ItemPreset[]>();
      for (const p of matches.slice(0, MAX_BRAND_RESULTS)) {
        const brand = p.brand ?? '其他';
        groups.set(brand, [...(groups.get(brand) ?? []), p]);
      }
      fill(
        results,
        ...[...groups]
          .sort(([a], [b]) => a.localeCompare(b, 'zh-Hant'))
          .map(([brand, list]) =>
            h('div', { class: 'brand-group' }, h('h5', null, brand), h('div', { class: 'preset-list' }, ...list.map(presetButton))),
          ),
        matches.length === 0 ? h('p', { class: 'muted small' }, '沒有符合的型號。') : null,
        matches.length > MAX_BRAND_RESULTS
          ? h('p', { class: 'muted small' }, `還有 ${matches.length - MAX_BRAND_RESULTS} 項，請輸入關鍵字縮小範圍。`)
          : null,
      );
    }

    render();
    slot.replaceChildren(
      h('h4', { class: 'picker-group' }, '品牌型號'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, '搜尋型號'), query),
      results,
    );
  }

  return {
    el,
    openKind: () => kind,
    toggle(next, from) {
      opener = from;
      if (kind === next) close();
      else open(next);
    },
    close,
  };
}
