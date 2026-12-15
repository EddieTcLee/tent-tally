/** Getting a plan out of the app: share links and PNG snapshots. */
import type { Stage, Store } from '../api';
import { APP_NAME } from '../config';
import { h } from './dom';
import { toast } from './toast';

export const SHARE_PREFIX = '#p=';

export function shareLink(store: Store): string {
  return location.origin + location.pathname + SHARE_PREFIX + store.toShareString();
}

/** System share sheet on touch devices, otherwise copy to the clipboard, otherwise a field to copy from. */
export async function sharePlan(store: Store): Promise<void> {
  const url = shareLink(store);
  if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: APP_NAME, url });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return; // user closed the sheet
    }
  }
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(url);
      toast('已複製分享連結');
      return;
    } catch {
      // Permission denied or no user activation: fall through to manual copy.
    }
  }
  showManualCopy(url);
}

function showManualCopy(url: string): void {
  const field = h('input', {
    class: 'copy-field',
    attrs: { type: 'text', readonly: true, value: url, 'aria-label': '分享連結' },
    on: { focus: () => field.select() },
  });
  toast('無法自動複製，請複製下面的連結：', { content: field, duration: 15000 });
  field.focus();
  field.select();
}

export async function saveImage(stage: Stage): Promise<void> {
  try {
    const blob = await stage.toImage();
    const url = URL.createObjectURL(blob);
    const link = h('a', { attrs: { href: url, download: `營位配置-${today()}.png` } });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (err) {
    console.error(err);
    toast('圖片產生失敗，請再試一次');
  }
}

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
