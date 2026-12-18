import { h } from '@prova/playground/dom';
import type { CatalogEntry, DashboardStatus, ScenarioCatalog } from '@prova/runner/dashboard';
import { countLine, groupScenarios } from '../model/catalog.ts';
import type { LatestOutcome } from '../model/now.ts';
import { hrefOf } from '../route.ts';
import { eyebrow } from './parts.ts';
import { jobState } from './states.ts';

export interface ScenariosView {
  status: DashboardStatus;
  catalog: ScenarioCatalog;
  /** The app whose verdicts are shown, if it has been run. */
  app: string | null;
  latest: LatestOutcome[];
}

/** Every scenario a run uses: what the anchor does, what a good app does, and each step. */
export function scenariosPage(view: ScenariosView, run: (only: string[]) => void): HTMLElement {
  const { status, catalog, app, latest } = view;
  const canRun = status.app !== null && (app === null || status.app.name === app);
  const busy = status.job?.state === 'running';
  const live = status.mode === 'live';
  return h(
    'div',
    { class: 'runs' },
    h(
      'section',
      { class: 'headline' },
      h(
        'div',
        {},
        h('h1', { tabindex: -1 }, countLine(catalog.scenarios)),
        h(
          'p',
          {},
          'Every way the anchor says no. Each run puts your app through them, one fresh anchor each, and holds it to what a good app does.',
        ),
      ),
      live &&
        h(
          'div',
          { class: 'actions' },
          h('a', { class: 'btn btn-go', href: hrefOf({ page: 'editor', from: null }) }, 'Write a scenario'),
        ),
    ),
    jobState(status.job),
    catalog.broken.length > 0 &&
      h(
        'section',
        { class: 'card card-bad', role: 'alert' },
        eyebrow(`Left out of runs · ${catalog.broken.length}`, 'bad'),
        h(
          'ul',
          {},
          ...catalog.broken.map((b) =>
            h(
              'li',
              {},
              h('b', { class: 'mono' }, `.prova/scenarios/${b.file}`),
              h('span', { class: 'dim' }, b.problems.join('; ')),
            ),
          ),
        ),
      ),
    ...groupScenarios(catalog.scenarios, latest).map((group) =>
      h(
        'section',
        { class: 'group', 'aria-label': group.name },
        h('h2', { class: 'group-h' }, group.name),
        h(
          'ul',
          { class: 'cards' },
          ...group.scenarios.map((s) => scenarioCard(s, { canRun, busy, live }, run)),
        ),
      ),
    ),
  );
}

function scenarioCard(
  s: CatalogEntry & { latest: LatestOutcome | null },
  o: { canRun: boolean; busy: boolean; live: boolean },
  run: (only: string[]) => void,
): HTMLElement {
  const verdict = s.latest?.verdict;
  return h(
    'li',
    { class: `scenario${verdict ? ` is-${verdict}` : ''}`, id: `scenario-${s.id}` },
    h(
      'div',
      { class: 'scenario-head' },
      h('span', { class: 'mono dim' }, s.custom ? `${s.code} · yours` : s.code),
      h('h3', {}, s.name),
      verdict &&
        h(
          'a',
          {
            class: `chip chip-${verdict}`,
            href: hrefOf({ page: 'run', id: s.latest!.runId, scenario: s.id }),
            title: s.latest!.reason,
          },
          `${verdict === 'struck' ? 'Struck' : 'Refused'} · run ${s.latest!.runNumber}`,
        ),
    ),
    h(
      'dl',
      { class: 'terms' },
      h('dt', {}, 'The anchor'),
      h('dd', {}, s.does),
      h('dt', {}, 'A good app'),
      h('dd', {}, s.expect),
      s.checkAs && h('dt', {}, 'Judged as'),
      s.checkAs && h('dd', { class: 'mono' }, s.checkAs),
    ),
    s.story.length === 0
      ? h('p', { class: 'legend' }, 'No steps: the anchor as it is, the case the others break.')
      : h(
          'ol',
          { class: 'steps' },
          ...s.story.map((step) =>
            h(
              'li',
              {},
              h('span', { class: 'mono dim' }, step.when),
              h('b', {}, step.name),
              h('code', { class: 'mono' }, step.did.join(' · ')),
            ),
          ),
        ),
    h(
      'div',
      { class: 'scenario-foot' },
      h('span', { class: 'mono dim' }, s.id),
      h('div', { class: 'grow' }),
      o.live &&
        h(
          'a',
          {
            class: 'btn btn-small',
            href: hrefOf({ page: 'editor', from: s.id }),
            'aria-label': `${s.custom ? 'Edit' : 'Copy'} ${s.name}`,
          },
          s.custom ? 'Edit' : 'Copy',
        ),
      o.canRun &&
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-small',
            disabled: o.busy,
            'aria-label': `Run ${s.name}`,
            onclick: () => run([s.id]),
          },
          'Run',
        ),
    ),
  );
}
