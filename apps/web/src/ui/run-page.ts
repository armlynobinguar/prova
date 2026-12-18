import { h } from '@prova/playground/dom';
import type { ScenarioResult } from '@prova/runner';
import type { DashboardStatus } from '@prova/runner/dashboard';
import type { RunSummary, StoredRun } from '@prova/runner/runs';
import { citedKeys } from '../model/cited.ts';
import { eventsOf } from '../model/events.ts';
import { foldRows, type Row } from '../model/fold.ts';
import { inspect } from '../model/inspect.ts';
import { sealView } from '../model/seal.ts';
import { commitLabel, sourceLabel } from '../model/list.ts';
import { hrefOf } from '../route.ts';
import { ago, duration } from './format.ts';
import { renderInspector } from './inspector.ts';
import { eyebrow, verdictChip } from './parts.ts';
import { jobState } from './states.ts';
import { timeline } from './timeline.ts';

export interface RunView {
  status: DashboardStatus;
  run: StoredRun;
  /** The scenario in the link, or null to open the one most worth looking at. */
  scenario: string | null;
  report: { html: string; json: string };
  now: number;
  /** The run to compare this one with, if there is one. */
  previous?: RunSummary | null;
  /** The run as the list has it: its seal says whether it is as it was signed. */
  summary?: RunSummary | null;
  /** Stamps the run on testnet; null where the dashboard can't. */
  stamp?: { go: () => void; busy: boolean; error: string | null } | null;
}

/** The scenario asked for, or the first refused one, or the first. */
export function scenarioToShow(run: StoredRun, id: string | null): ScenarioResult | undefined {
  const { results } = run.report;
  return results.find((r) => r.id === id) ?? results.find((r) => r.verdict === 'refused') ?? results[0];
}

/**
 * The row to open first. In a refusal that is the last call or payment it
 * cites, which is where it went wrong, or the last note when it cites no
 * other. Otherwise it is the first thing the verdict rests on.
 */
export function rowToShow(rows: readonly Row[], result: ScenarioResult): Row | undefined {
  const cited = rows.filter((r) => r.cited);
  if (result.verdict === 'struck') return cited[0] ?? rows[0];
  return cited.findLast((r) => r.events[0].kind !== 'note') ?? cited.at(-1) ?? rows[0];
}

export function runPage(view: RunView, run: (only: string[]) => void): HTMLElement {
  const result = scenarioToShow(view.run, view.scenario);
  if (!result) return h('div', { class: 'runs' }, h('h1', { tabindex: -1 }, 'This run had no scenarios'));
  return h(
    'div',
    {},
    toolbar(view, run),
    h('div', { class: 'run' }, scenarios(view.run, result.id), ...story(result)),
  );
}

function toolbar(
  { status, run, report, now, previous, summary, stamp }: RunView,
  rerun: (only: string[]) => void,
): HTMLElement {
  const refused = run.report.results.filter((r) => r.verdict === 'refused').map((r) => r.id);
  const canRun = status.app !== null && status.app.name === run.report.app;
  return h(
    'div',
    { class: 'bar' },
    h(
      'div',
      { class: 'bar-in' },
      h(
        'nav',
        { class: 'crumbs', 'aria-label': 'Where you are' },
        h('a', { href: hrefOf({ page: 'runs' }) }, 'All runs'),
        h('span', { 'aria-current': 'page' }, `run ${run.number}`),
      ),
      verdictChip(run.report),
      sealChip(summary),
      stampChip(summary),
      h(
        'span',
        { class: 'dim' },
        [
          sourceLabel(run),
          ...(run.commit ? [commitLabel(run.commit)] : []),
          ago(run.report.startedAt, now),
          duration(run.report.durationMs),
        ].join(' · '),
      ),
      h('div', { class: 'grow' }),
      previous &&
        h(
          'a',
          { class: 'btn', href: hrefOf({ page: 'compare', before: previous.id, after: run.id }) },
          `Compare with run ${previous.number}`,
        ),
      stamp &&
        summary?.seal?.state === 'signed' &&
        !summary.seal.stamp &&
        h(
          'button',
          {
            type: 'button',
            id: 'stamp-run',
            class: 'btn',
            disabled: stamp.busy,
            title: 'Put this run’s signed digest on the Stellar testnet, as a public timestamp',
            onclick: stamp.go,
          },
          stamp.busy ? 'Stamping…' : 'Stamp on testnet',
        ),
      h('a', { class: 'btn', href: report.json, download: `prova-run-${run.number}.json` }, 'Download JSON'),
      h('a', { class: 'btn', href: report.html }, 'Open report'),
      canRun &&
        refused.length > 0 &&
        h(
          'button',
          {
            type: 'button',
            id: 'run-refused',
            class: 'btn btn-go',
            disabled: status.job?.state === 'running',
            onclick: () => rerun(refused),
          },
          'Rerun refused',
        ),
    ),
    status.job && status.job.state !== 'done' && h('div', { class: 'bar-in' }, jobState(status.job)),
    stamp?.error &&
      h('div', { class: 'bar-in' }, h('p', { class: 'alert', role: 'alert' }, `Not stamped: ${stamp.error}`)),
    sealView(summary?.seal).broken &&
      h(
        'div',
        { class: 'bar-in' },
        h('p', { class: 'alert', role: 'alert' }, sealView(summary?.seal).detail),
      ),
  );
}

function sealChip(summary: RunSummary | null | undefined): HTMLElement {
  const seal = sealView(summary?.seal);
  return h('span', { class: `chip chip-seal is-${seal.tone}`, title: seal.detail }, seal.label);
}

/** Where the run was stamped on testnet, as a link anyone can follow. */
function stampChip(summary: RunSummary | null | undefined): HTMLElement | null {
  const stamp = summary?.seal?.stamp;
  if (!stamp) return null;
  return h(
    'a',
    { class: 'chip chip-seal is-ok', href: stamp.explorer, rel: 'noreferrer', target: '_blank' },
    `Stamped · ledger ${stamp.ledger}`,
  );
}

function scenarios(run: StoredRun, current: string): HTMLElement {
  const { results } = run.report;
  return h(
    'nav',
    { class: 'scenarios', 'aria-label': 'Scenarios' },
    eyebrow(results.length === 1 ? '1 scenario' : `${results.length} scenarios`),
    h(
      'ul',
      {},
      ...results.map((r) =>
        h(
          'li',
          {},
          h(
            'a',
            {
              href: hrefOf({ page: 'run', id: run.id, scenario: r.id }),
              class: `is-${r.verdict}`,
              'aria-current': r.id === current ? 'true' : undefined,
              'aria-label': `${r.name}, ${r.verdict}`,
            },
            h('span', { class: `pip is-${r.verdict}`, 'aria-hidden': 'true' }),
            h('span', { class: 'name' }, r.name),
            h('span', { class: 'mono dim' }, r.code),
          ),
        ),
      ),
    ),
  );
}

function story(result: ScenarioResult): HTMLElement[] {
  const { evidence, verdict } = result;
  const events = eventsOf(evidence);
  const rows = foldRows(events, citedKeys(result, events));
  const shown = rowToShow(rows, result);
  const panel = h('aside', { class: 'inspector', 'aria-label': 'Inspector', 'aria-live': 'polite' });
  const show = (row: Row | undefined) => renderInspector(panel, row ? inspect(row, result) : null);
  show(shown);
  return [
    h(
      'section',
      { class: 'story' },
      eyebrow(`${result.code} · ${verdict}`, verdict === 'struck' ? 'ok' : 'bad'),
      h('h1', { tabindex: -1 }, result.name),
      h('p', { class: 'why' }, result.reason),
      h(
        'dl',
        { class: 'terms' },
        h('dt', {}, 'The anchor'),
        h('dd', {}, result.does),
        h('dt', {}, 'A good app'),
        h('dd', {}, result.expect),
      ),
      evidence.error !== null && h('p', { class: 'alert' }, `Your app threw: ${evidence.error}`),
      evidence.timedOut && h('p', { class: 'alert' }, 'Your app was still running at the time limit.'),
      rows.length > 0 && timeline(rows, verdict, shown?.key ?? null, show),
      rows.some((r) => r.cited) &&
        h(
          'p',
          { class: 'legend' },
          'Rows with a coloured edge are the evidence for the verdict. Pick any row to see it whole.',
        ),
    ),
    panel,
  ];
}
