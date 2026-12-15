/** Editor for the selected item: name, size, shape, colour, angle. */
import type { Item, ItemKind, ItemPatch, ItemShape, Store } from '../api';
import { KIND_LABELS, SHAPE_LABELS } from '../core/catalog';
import { atItemLimit, duplicateSelected, markLimit, removeSelected, selectedItem } from './actions';
import { numberField, selectField, type NumberField } from './controls';
import { fill, h } from './dom';
import { usesMetres } from './format';

const SHAPES: Partial<Record<ItemKind, readonly ItemShape[]>> = {
  tent: ['dome', 'tunnel', 'tworoom', 'cabin', 'bell', 'tipi'],
  tarp: ['hexa', 'rect'],
  car: ['sedan', 'suv', 'van'],
};

const COLORS: readonly [value: number, name: string][] = [
  [0x6f8f72, '鼠尾草綠'],
  [0x2f5d46, '墨綠'],
  [0xc8b48c, '沙色'],
  [0xd9a441, '芥末黃'],
  [0xc0643b, '磚橘'],
  [0x8a5a3c, '咖啡'],
  [0x4f7da8, '湖藍'],
  [0x7b8794, '石板灰'],
  [0xe9e4d6, '米白'],
];

/** [min, max] per dimension in display units; the store clamps again on its side. */
const LIMITS = {
  cm: { l: [20, 3000], w: [20, 3000], h: [20, 1000] },
  m: { l: [1, 10], w: [0.5, 4], h: [0.5, 4] },
} as const;

interface Built {
  id: number;
  name: HTMLInputElement;
  dims: Record<'l' | 'w' | 'h', NumberField>;
  scale: number;
  shape: HTMLSelectElement | null;
  swatches: HTMLButtonElement[];
  angle: NumberField;
  duplicate: HTMLButtonElement;
}

export interface ItemEditor {
  el: HTMLElement;
  update(): void;
}

export function createItemEditor(store: Store): ItemEditor {
  const el = h('section', { class: 'panel-section editor', attrs: { 'aria-labelledby': 'editor-heading' } });
  let built: Built | null = null;

  /** Rebuilt only when another item is selected, so focus survives edits to the same item. */
  function update() {
    const item = selectedItem(store);
    if (!item) {
      built = null;
      el.hidden = true;
      el.replaceChildren();
      return;
    }
    if (built?.id !== item.id) built = build(item);
    sync(item, built);
    el.hidden = false;
  }

  function build(item: Item): Built {
    const id = item.id;
    const patch = (p: ItemPatch) => store.updateItem(id, p);

    const name = h('input', { attrs: { type: 'text', maxlength: 80, autocomplete: 'off' } });
    name.addEventListener('change', () => {
      const value = name.value.trim();
      if (value) patch({ name: value });
      else name.value = selectedItem(store)?.name ?? '';
    });

    const metres = usesMetres(item.kind);
    const unit = metres ? 'm' : 'cm';
    const scale = metres ? 1 : 100;
    const dimField = (key: 'l' | 'w' | 'h', label: string) =>
      numberField({
        label,
        unit,
        min: LIMITS[unit][key][0],
        max: LIMITS[unit][key][1],
        step: metres ? 0.01 : 1,
        digits: metres ? 2 : 0,
        onCommit(v) {
          if (v === null) return;
          const p: ItemPatch = {};
          p[key] = v / scale;
          patch(p);
        },
      });
    const dims = { l: dimField('l', '長'), w: dimField('w', '寬'), h: dimField('h', '高') };

    const shapes = SHAPES[item.kind];
    const shape = shapes
      ? selectField(
          '樣式',
          shapes.map((s) => [s, SHAPE_LABELS[s] ?? s] as const),
          (value) => patch({ shape: value as ItemShape }),
        )
      : null;

    const swatches = COLORS.map(([value, label]) => {
      const btn = h('button', { class: 'swatch', attrs: { 'aria-label': label, title: label }, on: { click: () => patch({ color: value }) } });
      btn.style.setProperty('--swatch', `#${value.toString(16).padStart(6, '0')}`);
      return btn;
    });

    const angle = numberField({
      label: '角度',
      unit: '°',
      min: 0,
      max: 359,
      step: 1,
      digits: 0,
      onCommit: (v) => v !== null && patch({ rot: v }),
    });
    const duplicate = h('button', { class: 'btn', on: { click: () => duplicateSelected(store) } }, '複製');

    fill(
      el,
      h(
        'div',
        { class: 'editor-head' },
        h('h2', { class: 'section-title', attrs: { id: 'editor-heading' } }, `編輯${KIND_LABELS[item.kind]}`),
        h('button', { class: 'btn btn-quiet btn-small', on: { click: () => store.select(null) } }, '完成'),
      ),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, '名稱'), name),
      h('div', { class: 'field-row' }, dims.l.el, dims.w.el, dims.h.el),
      shape ? h('div', { class: 'field-row' }, shape.el) : null,
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', attrs: { id: 'swatch-label' } }, '顏色'),
        h('div', { class: 'swatches', attrs: { role: 'group', 'aria-labelledby': 'swatch-label' } }, ...swatches),
      ),
      h(
        'div',
        { class: 'field-row editor-actions' },
        angle.el,
        duplicate,
        h('button', { class: 'btn btn-danger', on: { click: () => removeSelected(store) } }, '刪除'),
      ),
    );
    return { id, name, dims, scale, shape: shape?.select ?? null, swatches, angle, duplicate };
  }

  function sync(item: Item, b: Built) {
    if (document.activeElement !== b.name) b.name.value = item.name;
    b.dims.l.set(item.l * b.scale);
    b.dims.w.set(item.w * b.scale);
    b.dims.h.set(item.h * b.scale);
    if (b.shape) b.shape.value = item.shape;
    COLORS.forEach(([value], i) => b.swatches[i].setAttribute('aria-pressed', String(value === item.color)));
    b.angle.set(Math.round(item.rot) % 360);
    markLimit(b.duplicate, atItemLimit(store));
  }

  el.hidden = true;
  return { el, update };
}
