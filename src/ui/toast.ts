/** Short, non-blocking messages (the app never uses alert / confirm / prompt). */
import { h } from './dom';

const MAX_VISIBLE = 3;
let region: HTMLElement | null = null;

export interface ToastOptions {
  /** Extra content under the message, e.g. a link to copy by hand. Adds a close button. */
  content?: Node;
  duration?: number;
}

export function toast(message: string, opts: ToastOptions = {}): void {
  region ??= document.body.appendChild(
    h('div', { class: 'toasts', attrs: { role: 'status', 'aria-live': 'polite' } }),
  );
  const item = h('div', { class: 'toast' }, h('p', null, message));
  if (opts.content) {
    item.append(
      opts.content,
      h('button', { class: 'toast-close', attrs: { 'aria-label': '關閉' }, on: { click: () => item.remove() } }, '×'),
    );
  }
  region.append(item);
  while (region.childElementCount > MAX_VISIBLE) region.firstElementChild?.remove();
  window.setTimeout(() => item.remove(), opts.duration ?? 3200);
}
