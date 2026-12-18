import { h } from '@prova/playground/dom';
import type { RunSummary, StoredRun } from '@prova/runner/runs';
import { changeLine, compareRuns, type Change, type ScenarioDiff, type Side } from '../model/compare.ts';
import { hrefOf } from '../route.ts';
import { eyebrow } from './parts.ts';

export interface CompareView {
  before: StoredRun;
  after: StoredRun;
  /** Runs to pick from instead, newest first. */
  runs: RunSummary[];
}

const WORDS: Record<Change, string> = {
  fixed: 'Fixed',
  broke: 'Broke',
  'still-refused': 'Still refused',
  'still-struck': 'Still struck',
  'only-before': 'Not run again',
  'only-after': 'New in this run',
};

/** Two runs side by side: what the change between them did to each scenario. */
export function comparePage({ before, after, runs }: CompareView): HTMLElement {
  const c = compareRuns(before, after);
  const pick = (which: 'before' | 'after', current: StoredRun) =>
    h(
      'select',
      {
        id: `compare-${which}`,
        'aria-label': which === 'before' ? 'Earlier run' : 'Later run',
        onchange: (e) => {
          const id = (e.target as HTMLSelectElement).value;
          location.hash = hrefOf({
            page: 'compare',
            before: which === 'before' ? id : before.id,
            after: which === 'after' ? id : after.id,
          });
        },
      },
      ...runs.map((r) =>
        h(
          'option',
          { value: r.id, selected: r.id === current.id },
          `Run ${r.number} · ${r.struck}/${r.struck + r.refused}${r.app === current.report.app ? '' : ` · ${r.app}`}`,
        ),
      ),
    );
  return h(
    'div',
    {},
    h(
      'div',
      { class: 'bar' },
      h(
        'div',
        { class: 'bar-in' },
        h(
          'nav',
          { class: 'crumbs', 'aria-label': 'Where you are' },
          h('a', { href: hrefOf({ page: 'runs' }) }, 'All runs'),
          h('span', { 'aria-current': 'page' }, `run ${before.number} → run ${after.number}`),
        ),
        h('div', { class: 'grow' }),
        pick('before', before),
        h('span', { class: 'dim', 'aria-hidden': 'true' }, '→'),
        pick('after', after),
      ),
    ),
    h(
      'div',
      { class: 'runs' },
      h(
        'section',
        { class: 'headline' },
        h(
          'div',
          {},
          h('h1', { tabindex: -1 }, `${changeLine(c)}.`),
          h(
            'p',
            {},
            `Run ${before.number} (${before.report.struck}/${before.report.results.length} struck) against run ${after.number} (${after.report.struck}/${after.report.results.length}) of ${after.report.app}.`,
          ),
        ),
      ),
      !c.sameApp &&
        h(
          'p',
          { class: 'alert' },
          `These are runs of two apps: ${before.report.app} and ${after.report.app}.`,
        ),
      c.settings.length > 0 &&
        h(
          'section',
          { class: 'card' },
          eyebrow('Settings that differ'),
          h(
            'ul',
            { class: 'problems' },
            ...c.settings.map((s) =>
              h('li', {}, `${s.key}: ${s.before ?? 'default'} → ${s.after ?? 'default'}`),
            ),
          ),
        ),
      h(
        'div',
        { class: 'table' },
        h(
          'table',
          { class: 'compare' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              ...['Scenario', `Run ${before.number}`, `Run ${after.number}`, 'Change'].map((t) =>
                h('th', { scope: 'col' }, t),
              ),
            ),
          ),
          h('tbody', {}, ...c.rows.map((row) => compareRow(row, before, after))),
        ),
      ),
    ),
  );
}

function cell(side: Side | null, run: StoredRun, id: string): HTMLElement {
  if (!side) return h('td', { class: 'dim' }, 'not run');
  return h(
    'td',
    {},
    h(
      'a',
      { class: `chip chip-${side.verdict}`, href: hrefOf({ page: 'run', id: run.id, scenario: id }) },
      side.verdict === 'struck' ? 'Struck' : 'Refused',
    ),
    h('small', {}, `${side.reason} · ${side.calls} ${side.calls === 1 ? 'call' : 'calls'}`),
  );
}

function compareRow(row: ScenarioDiff, before: StoredRun, after: StoredRun): HTMLElement {
  return h(
    'tr',
    { class: `change-${row.change}` },
    h('th', { scope: 'row' }, h('b', {}, row.name), h('small', { class: 'mono' }, `${row.code} · ${row.id}`)),
    cell(row.before, before, row.id),
    cell(row.after, after, row.id),
    h('td', { class: `mono change` }, WORDS[row.change]),
  );
}
