/** Short, non-blocking messages (the app never uses alert / confirm / prompt). */
import { h } from './dom';

const MAX_VISIBLE = 3;
let region: HTMLElement | null = null;

export interface ToastOptions {
  /** Extra content under the message, e.g. a link to copy by hand. Adds a close button. */
  content?: Node;
  duration?: number;
}

/**
 * Toasts sit at the bottom of the 3D view, just above the strip kept for the selection bar, so they
 * never cover the status card's verdict or the selection bar (and on phones they stay above the sheet).
 */
export function toast(message: string, opts: ToastOptions = {}): void {
  region ??= (document.querySelector('.viewport') ?? document.body).appendChild(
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
