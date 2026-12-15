/** Quick actions over the 3D view for the selected item. */
import type { Store } from '../api';
import { KIND_LABELS } from '../core/catalog';
import { atItemLimit, duplicateSelected, markLimit, removeSelected, ROTATE_STEP, rotateSelected, selectedItem } from './actions';
import { h } from './dom';

export function createSelectionBar(store: Store): HTMLElement {
  const name = h('p', { class: 'selbar-name' });
  const action = (label: string, run: () => void, cls = '') =>
    h('button', { class: cls, on: { click: run } }, label);
  // Stays clickable at the item limit, so a tap explains why instead of doing nothing.
  const duplicate = action('複製', () => duplicateSelected(store));

  const bar = h(
    'div',
    { class: 'selbar', attrs: { role: 'group', 'aria-label': '選取的裝備' } },
    name,
    h(
      'div',
      { class: 'selbar-actions' },
      action(`左轉 ${ROTATE_STEP}°`, () => rotateSelected(store, ROTATE_STEP)),
      action(`右轉 ${ROTATE_STEP}°`, () => rotateSelected(store, -ROTATE_STEP)),
      action('轉 90°', () => rotateSelected(store, 90)),
      duplicate,
      action('刪除', () => removeSelected(store), 'is-danger'),
    ),
  );

  const sync = () => {
    const item = selectedItem(store);
    bar.hidden = !item;
    if (item) name.textContent = item.name || KIND_LABELS[item.kind];
    markLimit(duplicate, atItemLimit(store));
  };
  sync();
  store.subscribe((_plan, change) => {
    if (change !== 'transient' && change !== 'site') sync();
  });
  return bar;
}
