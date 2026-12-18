import { h } from '@prova/playground/dom';
import { hrefOf, type Page, type Route } from '../route.ts';

/** The dashboard's places, in the order you'd use them. A run and a comparison sit under Runs. */
export const TABS: readonly { route: Route; label: string; under: Page[] }[] = [
  { route: { page: 'runs' }, label: 'Runs', under: ['runs', 'run', 'compare'] },
  { route: { page: 'scenarios' }, label: 'Scenarios', under: ['scenarios'] },
  { route: { page: 'editor', from: null }, label: 'Editor', under: ['editor'] },
  { route: { page: 'settings' }, label: 'Settings', under: ['settings'] },
  { route: { page: 'callbacks' }, label: 'Callbacks', under: ['callbacks'] },
];

export function tabs(current: Page): HTMLElement {
  return h(
    'nav',
    { class: 'tabs', 'aria-label': 'Dashboard' },
    h(
      'ul',
      { class: 'tabs-in' },
      ...TABS.map((t) =>
        h(
          'li',
          {},
          h(
            'a',
            { href: hrefOf(t.route), 'aria-current': t.under.includes(current) ? 'page' : undefined },
            t.label,
          ),
        ),
      ),
    ),
  );
}
