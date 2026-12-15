/** Labelled form controls that commit on `change` (not every keystroke) and reject bad input gently. */
import { h } from './dom';
import { num } from './format';
import { toast } from './toast';

export interface NumberField {
  el: HTMLLabelElement;
  input: HTMLInputElement;
  /** Shows a value from the store (null = empty). */
  set(value: number | null): void;
}

interface NumberFieldOptions {
  label: string;
  unit?: string;
  min: number;
  max: number;
  step: number;
  /** Decimal places shown. */
  digits?: number;
  /** Empty input commits null instead of being rejected. */
  optional?: boolean;
  onCommit(value: number | null): void;
}

export function numberField(o: NumberFieldOptions): NumberField {
  const input = h('input', {
    attrs: { type: 'number', inputmode: 'decimal', min: o.min, max: o.max, step: o.step },
  });
  let last: number | null = null;
  const show = (v: number | null) => {
    input.value = v === null ? '' : num(v, o.digits ?? 2);
  };

  input.addEventListener('change', () => {
    const raw = input.value.trim();
    if (raw === '' && o.optional && !input.validity.badInput) {
      last = null;
      o.onCommit(null);
      return;
    }
    const v = Number(raw);
    if (raw === '' || input.validity.badInput || !Number.isFinite(v) || v < o.min || v > o.max) {
      toast(`${o.label}請輸入 ${num(o.min)}–${num(o.max)} 之間的數字`);
      show(last);
      return;
    }
    last = v;
    o.onCommit(v);
  });

  const el = h(
    'label',
    { class: 'field' },
    h('span', { class: 'field-label' }, o.label),
    h('span', { class: 'field-input' }, input, o.unit ? h('span', { class: 'unit' }, o.unit) : null),
  );
  return {
    el,
    input,
    set(v) {
      last = v;
      show(v);
    },
  };
}

export interface SelectField {
  el: HTMLLabelElement;
  select: HTMLSelectElement;
}

export function selectField(
  label: string,
  options: readonly (readonly [value: string, text: string])[],
  onChange: (value: string) => void,
): SelectField {
  const select = h('select', { on: { change: () => onChange(select.value) } });
  select.append(...options.map(([value, text]) => h('option', { attrs: { value } }, text)));
  const el = h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), select);
  return { el, select };
}
