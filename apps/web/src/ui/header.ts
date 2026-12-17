import { fill, h } from '@prova/playground/dom';
import type { DashboardStatus } from '@prova/runner/dashboard';
import { hrefOf } from '../route.ts';
import { eyebrow } from './parts.ts';

// Next to the script, whichever folder the dashboard is served from.
const FAVICON = new URL('favicon.svg', import.meta.url).pathname;

export interface HeaderView {
  status: DashboardStatus | null;
  /** The run on screen, e.g. "run 12", or null on the list of runs. */
  run: string | null;
  app: string | null;
}

export function renderHeader(bar: HTMLElement, view: HeaderView): void {
  const runs = hrefOf({ page: 'runs' });
  fill(
    bar,
    h(
      'div',
      { class: 'bar-in' },
      h(
        'a',
        { class: 'brand', href: runs, 'aria-label': 'Prova, all runs' },
        h('img', { src: FAVICON, alt: '', width: 28, height: 28 }),
        'Prova',
      ),
      h(
        'nav',
        { class: 'crumbs', 'aria-label': 'Where you are' },
        view.app && h('span', {}, view.app),
        view.run && h('a', { href: runs }, 'runs'),
        view.run && h('span', { 'aria-current': 'page' }, view.run),
      ),
      h('div', { class: 'grow' }),
      live(view.status),
    ),
  );
}

function live(status: DashboardStatus | null): HTMLElement | null {
  if (!status) return null;
  const busy = status.job?.state === 'running';
  const [dot, text] =
    status.mode === 'sample'
      ? ['dot dot-sample', 'Sample runs']
      : busy
        ? ['dot dot-busy', 'Running']
        : ['dot', 'Local dashboard'];
  return h('span', { class: 'live' }, h('span', { class: dot, 'aria-hidden': 'true' }), eyebrow(text));
}
