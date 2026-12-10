import type { Session } from '../flow/session.ts';
import { fill, h } from './dom.ts';

/**
 * The transaction's path so far: the statuses it passed, then where it ended.
 * Hidden until a transaction is open.
 */
export function renderTimeline(root: HTMLElement, session: Session): void {
  if (!session.transfer) {
    fill(root);
    root.hidden = true;
    return;
  }
  root.hidden = false;
  const seen = session.statuses;
  const last = seen.at(-1);
  const finalBad = last && ['error', 'refunded', 'expired'].includes(last);
  // Show completed ahead as where the transfer is heading, until it gets there or fails.
  const path = finalBad || last === 'completed' ? seen : [...seen, 'completed'];
  const t = session.transfer;
  fill(
    root,
    h('h2', {}, 'The transaction'),
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, 'Id'),
      h('dd', {}, h('code', {}, t.id)),
      h('dt', {}, 'Pay to'),
      h('dd', {}, h('code', {}, t.account)),
      h('dt', {}, `Memo (${t.memoType})`),
      h('dd', {}, h('code', {}, t.memo)),
    ),
    h(
      'ol',
      { class: 'timeline', 'aria-label': 'Status so far' },
      ...path.map((s) =>
        h(
          'li',
          {
            class: seen.includes(s)
              ? s === last
                ? finalBad
                  ? 'is-bad'
                  : 'is-now'
                : 'is-past'
              : 'is-future',
          },
          s,
        ),
      ),
    ),
    session.statusMessage && h('p', { class: 'hint' }, session.statusMessage),
  );
}
