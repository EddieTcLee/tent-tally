/**
 * Floating verdict over the 3D view: does everything fit, and if not, what's wrong.
 * On phone-sized screens it starts as a single verdict line (tap to expand), so it covers as
 * little of the pitch as possible; the empty-plan hints show expanded since nothing is hidden yet.
 */
import type { Issue, Plan, Status, Store } from '../api';
import { checkPlan } from '../core/check';
import { autoArrange } from './arrange';
import { fill, h, icon, ICONS } from './dom';

const MAX_ISSUES = 4;

/** Problems that moving items around can fix (unlike, say, a tent taller than the shelter). */
const placementError = (issue: Issue) => issue.level === 'error' && (issue.code === 'outside' || issue.code === 'overlap');

const VERDICT: Record<Status, string> = {
  ok: '放得下 ✓',
  warn: '有地方要注意',
  error: '放不下',
};

/** Same breakpoint as the bottom sheet / sidebar switch in style.css. */
const narrow = matchMedia('(max-width: 899px)');

export function createStatusCard(store: Store): HTMLElement {
  const verdictText = h('span');
  const count = h('span', { class: 'verdict-count' });
  const verdict = h('p', { class: 'verdict', attrs: { 'aria-live': 'polite' } }, verdictText, count);
  const detail = h('div', { class: 'status-detail', attrs: { id: 'status-detail' } });
  const toggle = h(
    'button',
    {
      class: 'icon-btn status-toggle',
      attrs: { 'aria-controls': 'status-detail', 'aria-label': '顯示或收合檢查細節' },
      on: { click: () => setOpen(toggle.getAttribute('aria-expanded') !== 'true', true) },
    },
    icon(ICONS.chevronUp),
  );
  const head = h('div', { class: 'status-head' }, verdict, toggle);
  const card = h('section', { class: 'status-card', attrs: { 'aria-label': '配置檢查' } }, head, detail);
  // The whole verdict line is the tap target, not just the chevron.
  head.addEventListener('click', (e) => {
    if (!toggle.contains(e.target as Node)) toggle.click();
  });

  /** The user's own choice wins over the automatic one once they have tapped. */
  let chosen: boolean | null = null;
  let empty = true;
  function setOpen(open: boolean, byUser = false) {
    if (byUser) chosen = open;
    toggle.setAttribute('aria-expanded', String(open));
    detail.hidden = !open;
    card.classList.toggle('is-collapsed', !open);
  }
  const autoOpen = () => setOpen(chosen ?? (!narrow.matches || empty));
  narrow.addEventListener('change', autoOpen);

  const issueRow = (issue: Issue) =>
    h(
      'li',
      null,
      h(
        'button',
        { class: `issue-btn is-${issue.level}`, on: { click: () => store.select(issue.itemId) } },
        issue.message,
      ),
    );

  // Runs on every drag frame, so skip the DOM work when nothing visible changed.
  let shownKey = '';
  function render(plan: Plan) {
    if (empty !== (plan.items.length === 0)) {
      empty = plan.items.length === 0;
      autoOpen();
    }
    if (plan.items.length === 0) {
      if (shownKey === 'empty') return;
      shownKey = 'empty';
      card.dataset.status = 'empty';
      verdictText.textContent = '從這裡開始';
      count.textContent = '';
      detail.replaceChildren(
        h(
          'ol',
          { class: 'hint' },
          h('li', null, '在「營位」挑選營區，或輸入營位長寬'),
          h('li', null, '在「裝備」加入帳篷、天幕或車輛'),
          h('li', null, '在畫面上拖曳物件，調整擺放位置'),
        ),
        h('p', { class: 'hint-more' }, '有了裝備，「查帳」會幫你找出放得下的營位'),
      );
      return;
    }

    const result = checkPlan(plan);
    const key = [result.status, plan.items.length, ...result.issues.map((i) => `${i.itemId}:${i.message}`)].join('\n');
    if (key === shownKey) return;
    shownKey = key;

    card.dataset.status = result.status;
    verdictText.textContent = VERDICT[result.status];
    // Shown only while collapsed (CSS), so the single line still says how much is wrong.
    count.textContent = result.issues.length ? ` · ${result.issues.length} 項` : '';
    if (result.issues.length === 0) {
      detail.replaceChildren(h('p', { class: 'status-note' }, `${plan.items.length} 件裝備都在營位內，沒有超出或重疊。`));
      return;
    }
    const more = result.issues.length - MAX_ISSUES;
    fill(
      detail,
      h(
        'ul',
        { class: 'issues' },
        ...result.issues.slice(0, MAX_ISSUES).map(issueRow),
        more > 0 ? h('li', { class: 'issues-more' }, `還有 ${more} 項`) : null,
      ),
      result.issues.some(placementError)
        ? h('button', { class: 'btn btn-small status-action', on: { click: () => autoArrange(store) } }, '試試自動排列')
        : null,
    );
  }

  empty = store.get().items.length === 0;
  autoOpen();
  render(store.get());
  store.subscribe((plan, change) => {
    if (change !== 'selection') render(plan);
  });
  return card;
}
