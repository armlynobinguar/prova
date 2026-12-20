import { h } from '@prova/playground/dom';
import type { DashboardStatus, Job } from '@prova/runner/dashboard';
import { hrefOf } from '../route.ts';
import { command, eyebrow } from './parts.ts';

/** Nothing has been run yet: how to make the first run. */
export function noRuns(status: DashboardStatus, run: () => void): HTMLElement {
  return h(
    'section',
    { class: 'state' },
    h('span', { class: 'hall dim', 'aria-hidden': 'true' }, '—'),
    h('h1', { tabindex: -1 }, 'No runs yet'),
    status.app
      ? h(
          'p',
          {},
          `Put ${status.app.name} through all 14 scenarios. It takes about a second, and each one comes back struck or refused, with the calls that show why.`,
        )
      : h(
          'p',
          {},
          'Run your app from a terminal and the run shows up here by itself. Each scenario comes back struck or refused, with the calls that show why.',
        ),
    status.app
      ? h('button', { type: 'button', id: 'run-all', class: 'btn btn-go', onclick: run }, 'Run all scenarios')
      : firstRun(),
  );
}

/** From nothing to a first run, for someone who opened the dashboard before anything else. */
function firstRun(): HTMLElement {
  const step = (text: string, line: string) => h('li', {}, h('p', {}, text), command(line));
  return h(
    'div',
    { class: 'first-run' },
    h(
      'ol',
      {},
      step(
        'Write an app file. It finds the anchor already, and you fill in the rest.',
        'npx useprova init my-app.ts',
      ),
      step('Run it. This page shows the run as soon as it is done.', 'npx useprova run my-app.ts'),
    ),
    h('p', {}, 'Or look around first, with an app that gets two wrong:'),
    command('npx useprova run --demo'),
  );
}

/** The first look is taking a while. Shown after a moment, so a quick one doesn't flash. */
export function loading(): HTMLElement {
  return h('p', { class: 'state-loading', role: 'status' }, 'Reading your runs…');
}

/** Something on the page broke while drawing it. Better said than a blank page. */
export function broken(reason: string): HTMLElement {
  return h(
    'section',
    { class: 'state state-bad', role: 'alert' },
    eyebrow('This page broke', 'bad'),
    h('h1', { tabindex: -1 }, 'Prova couldn’t show this'),
    h('p', {}, 'The rest of the dashboard still works. A run’s file that was edited by hand can do this.'),
    h('p', { class: 'mono dim' }, reason),
    h(
      'div',
      { class: 'actions' },
      h('a', { class: 'btn', href: hrefOf({ page: 'runs' }) }, 'See all runs'),
      h('a', { class: 'btn', href: 'https://github.com/armlynobinguar/prova/issues' }, 'Report it'),
    ),
  );
}

/** The runs don't load. On your machine the dashboard was most likely stopped; on useprova.dev it's the connection. */
export function unreachable(reason: string, retry: () => void, hosted = false): HTMLElement {
  if (hosted)
    return h(
      'section',
      { class: 'state state-bad', role: 'alert' },
      eyebrow('Can’t load the sample', 'bad'),
      h('h1', { tabindex: -1 }, 'The sample runs didn’t load'),
      h('p', {}, 'Check your connection, then try again.'),
      h('p', { class: 'mono dim' }, reason),
      h('button', { type: 'button', id: 'retry', class: 'btn', onclick: retry }, 'Try again'),
    );
  return h(
    'section',
    { class: 'state state-bad', role: 'alert' },
    eyebrow('Can’t reach the dashboard', 'bad'),
    h('h1', { tabindex: -1 }, 'The dashboard isn’t answering'),
    h(
      'p',
      {},
      'It was probably stopped. Start it again in your terminal, and this page picks up where it was.',
    ),
    h('p', { class: 'mono dim' }, reason),
    h('button', { type: 'button', id: 'retry', class: 'btn', onclick: retry }, 'Try again'),
  );
}

export function noSuchRun(): HTMLElement {
  return h(
    'section',
    { class: 'state' },
    h('h1', { tabindex: -1 }, 'No such run'),
    h('p', {}, 'It may have been deleted, or it is in another folder of runs.'),
    h('a', { class: 'btn', href: hrefOf({ page: 'runs' }) }, 'See all runs'),
  );
}

/** A run going on, or one that couldn't. Null when there is nothing to say. */
export function jobState(job: Job | null): HTMLElement | null {
  if (job?.state === 'running') {
    const done = job.finished.length;
    const last = job.finished.at(-1);
    return h(
      'section',
      { class: 'state state-wide', 'aria-live': 'polite' },
      eyebrow(`Running · ${done} of ${job.total}`),
      h('progress', { max: job.total, value: done, 'aria-label': 'Scenarios finished' }),
      h('p', {}, last ? `${last.name}: ${last.verdict}` : 'Starting your app'),
    );
  }
  if (job?.state === 'failed')
    return h(
      'section',
      { class: 'state state-wide state-bad', role: 'alert' },
      eyebrow('The run didn’t finish', 'bad'),
      h('p', {}, job.error ?? 'Your app could not be run'),
      h('p', { class: 'dim' }, 'Fix it and run again: the dashboard reads your app file each time.'),
    );
  return null;
}
