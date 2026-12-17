import { h } from '@prova/playground/dom';
import type { Verdict } from '@prova/runner';
import type { Row } from '../model/fold.ts';
import { offset, shorten } from './format.ts';

/** The run's rows, in order. Picking one shows it in the inspector. */
export function timeline(
  rows: readonly Row[],
  verdict: Verdict,
  selected: string | null,
  pick: (row: Row) => void,
): HTMLElement {
  const buttons = new Map<string, HTMLButtonElement>();
  const list = h(
    'ol',
    { class: 'timeline', 'aria-label': 'What happened, in order' },
    ...rows.map((row) => {
      const [e] = row.events;
      const times = row.events.length;
      const button = h(
        'button',
        {
          type: 'button',
          class: row.cited ? `cited-${verdict}` : undefined,
          'aria-pressed': String(row.key === selected),
          onclick: () => {
            // Changed in place, so the button keeps the keyboard's focus.
            for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === row.key));
            pick(row);
          },
        },
        h('span', { class: 't' }, offset(e.ms)),
        h('span', { class: 'who' }, e.direction),
        h('span', { class: 'what' }, shorten(e.title), times > 1 && h('b', {}, ` ×${times}`)),
        h('span', { class: `status ${e.tone}` }, e.status),
      );
      buttons.set(row.key, button);
      return h('li', {}, button);
    }),
  );
  return list;
}
