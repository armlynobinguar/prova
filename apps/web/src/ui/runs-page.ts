import { h } from '@prova/playground/dom';
import type { DashboardStatus, RunList } from '@prova/runner/dashboard';
import type { RunSummary } from '@prova/runner/runs';
import { commitLabel, coverage, FILTERS, filterRuns, sourceLabel, type Filter } from '../model/list.ts';
import { appsIn, marks, partName, standing, type LatestOutcome } from '../model/now.ts';
import { sealView } from '../model/seal.ts';
import { hrefOf } from '../route.ts';
import { ago, duration } from './format.ts';
import { command, eyebrow, hallmark, verdictChip } from './parts.ts';
import { jobState, noRuns } from './states.ts';

export interface RunsView {
  status: DashboardStatus;
  list: RunList;
  /** The app whose runs are shown. */
  app: string | null;
  filter: Filter;
  now: number;
}

export interface RunsActions {
  run: (only: string[] | null) => void;
  filter: (filter: Filter) => void;
  app: (app: string) => void;
}

export function runsPage(view: RunsView, act: RunsActions): HTMLElement {
  const { status, list, app } = view;
  if (list.runs.length === 0 || app === null)
    return h(
      'div',
      { class: 'runs' },
      jobState(status.job) ?? noRuns(status, () => act.run(null)),
      unreadable(list),
    );
  const latest = standing(list.runs, app);
  const refused = latest.filter((o) => o.verdict === 'refused');
  return h(
    'div',
    { class: 'runs' },
    headline(view, latest, refused, act),
    jobState(status.job),
    h(
      'ul',
      { class: 'marks', 'aria-label': 'By SEP' },
      ...marks(latest).map((m) => {
        const verdict = m.struck === m.total ? 'struck' : 'refused';
        return h(
          'li',
          {},
          hallmark(m.code, verdict),
          h(
            'div',
            {},
            h('b', {}, m.name),
            h(
              'span',
              { class: `mono ${verdict === 'struck' ? 'ok' : 'bad'}` },
              verdict === 'struck'
                ? `${m.struck} of ${m.total} struck`
                : `${m.total - m.struck} of ${m.total} refused`,
            ),
          ),
        );
      }),
    ),
    h('div', { class: 'split' }, runsTable(view, act), aside(view, refused, act)),
  );
}

function headline(
  { status, app }: RunsView,
  latest: LatestOutcome[],
  refused: LatestOutcome[],
  act: RunsActions,
): HTMLElement {
  const first = refused[0];
  const busy = status.job?.state === 'running';
  // Only the app the dashboard was started with can be run from it.
  const canRun = status.app !== null && status.app.name === app;
  const button = (id: string, label: string, only: string[] | null, go: boolean) =>
    h(
      'button',
      { type: 'button', id, class: go ? 'btn btn-go' : 'btn', disabled: busy, onclick: () => act.run(only) },
      label,
    );
  return h(
    'section',
    { class: 'headline' },
    h(
      'div',
      {},
      h('h1', { tabindex: -1 }, `${latest.length - refused.length} of ${latest.length} struck.`),
      h(
        'p',
        {},
        refused.length === 0
          ? `${app} handled every scenario it was last run against.`
          : `${app}, by each scenario’s newest verdict. Refused means it didn’t do what a good app does.`,
      ),
    ),
    h(
      'div',
      { class: 'actions' },
      first &&
        h(
          'a',
          {
            class: canRun ? 'btn' : 'btn btn-go',
            href: hrefOf({ page: 'run', id: first.runId, scenario: first.id }),
          },
          refused.length === 1 ? 'Open the refusal' : 'Open refusals',
        ),
      canRun &&
        first &&
        button(
          'run-refused',
          'Rerun refused',
          refused.map((o) => o.id),
          false,
        ),
      canRun && button('run-all', 'Run all scenarios', null, true),
    ),
  );
}

function runsTable({ list, app, filter, now }: RunsView, act: RunsActions): HTMLElement {
  const shown = filterRuns(
    list.runs.filter((r) => r.app === app),
    filter,
  );
  return h(
    'section',
    { 'aria-labelledby': 'runs-h' },
    h(
      'div',
      { class: 'list-head' },
      h('h2', { id: 'runs-h' }, 'Runs'),
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': 'Show' },
        ...FILTERS.map((f) =>
          h(
            'button',
            {
              type: 'button',
              id: `filter-${f.id}`,
              'aria-pressed': String(f.id === filter),
              onclick: () => act.filter(f.id),
            },
            f.label,
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'table' },
      shown.length === 0
        ? h(
            'p',
            { class: 'none' },
            filter === 'ci' ? 'No runs from CI here.' : 'No refused runs. Every one here was struck.',
          )
        : h(
            'table',
            {},
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                ...['Run', 'Verdict', 'From', 'Commit', 'Took'].map((t) => h('th', { scope: 'col' }, t)),
              ),
            ),
            h('tbody', {}, ...shown.map((r) => runRow(r, now))),
          ),
    ),
    unreadable(list),
  );
}

function runRow(r: RunSummary, now: number): HTMLElement {
  return h(
    'tr',
    {},
    h(
      'td',
      {},
      h('a', { href: hrefOf({ page: 'run', id: r.id, scenario: null }) }, `Run ${r.number}`),
      h('small', {}, coverage(r)),
    ),
    h('td', {}, verdictChip(r), sealNote(r)),
    h('td', {}, sourceLabel(r), h('small', { title: r.startedAt }, ago(r.startedAt, now))),
    h(
      'td',
      {
        class: `mono dim commit${r.commit ? '' : ' is-empty'}`,
        title: r.commit?.dirty ? 'With changes that weren’t committed' : undefined,
      },
      commitLabel(r.commit),
    ),
    h('td', { class: 'mono took' }, duration(r.durationMs)),
  );
}

/** A line under the verdict: signed, unsigned, or a warning that it can't be trusted. */
function sealNote(r: RunSummary): HTMLElement {
  const seal = sealView(r.seal);
  const stamped = r.seal?.stamp ? ' · stamped' : '';
  return h('small', { class: `seal-note is-${seal.tone}`, title: seal.detail }, seal.label + stamped);
}

function aside({ status, list, app }: RunsView, refused: LatestOutcome[], act: RunsActions): HTMLElement {
  const apps = appsIn(list.runs);
  const picker = h(
    'select',
    { id: 'app', 'aria-label': 'App', onchange: (e) => act.app((e.target as HTMLSelectElement).value) },
    ...apps.map((name) => h('option', { value: name, selected: name === app }, name)),
  );
  return h(
    'aside',
    {},
    refused.length > 0 &&
      h(
        'section',
        { class: 'card card-bad' },
        eyebrow(`Refused now · ${refused.length}`, 'bad'),
        h(
          'ul',
          {},
          ...refused.map((o) =>
            h(
              'li',
              {},
              h(
                'a',
                { href: hrefOf({ page: 'run', id: o.runId, scenario: o.id }) },
                h('b', {}, o.name),
                h('span', { class: 'dim' }, o.reason),
                h('span', { class: 'mono dim' }, `${partName(o.code)} · run ${o.runNumber}`),
              ),
            ),
          ),
        ),
      ),
    apps.length > 1 && h('section', { class: 'card' }, eyebrow('App'), picker),
    status.mode === 'sample'
      ? h(
          'section',
          { class: 'card' },
          eyebrow('See your own app here'),
          h('p', {}, 'These are real runs of Prova’s demo app, made when this site was built.'),
          command('pnpm dashboard my-app.ts'),
        )
      : h(
          'section',
          { class: 'card' },
          eyebrow('From a terminal'),
          h('p', {}, 'A run made there shows up here by itself.'),
          command(`pnpm ${status.app?.command ?? 'prova run my-app.ts'}`),
          !status.app && h('p', { class: 'dim' }, 'Start the dashboard with your app to run it from here.'),
        ),
  );
}

function unreadable(list: RunList): HTMLElement | null {
  if (list.unreadable === 0) return null;
  const files = list.unreadable === 1 ? '1 file' : `${list.unreadable} files`;
  return h('p', { class: 'legend' }, `${files} in the runs folder couldn’t be read as a run.`);
}
