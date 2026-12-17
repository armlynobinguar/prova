import { Bench } from './bench/bench.ts';
import type { Store } from './bench/history.ts';
import { Scenarios } from './bench/scenarios.ts';
import { RecordingClient, type FetchLike } from './flow/exchange.ts';
import { Playground } from './flow/runner.ts';
import type { Options } from './flow/session.ts';
import { stepInfo, type StepId } from './flow/steps.ts';
import { Workbench } from './ui/bench/workbench.ts';
import { fill, h } from './ui/dom.ts';
import { renderOptions, type OptionsForm } from './ui/options-view.ts';
import { renderOutcome } from './ui/outcome.ts';
import { renderSession } from './ui/session-view.ts';
import { renderSteps } from './ui/steps-view.ts';
import type { openTerminal } from './terminal.ts';
import { renderTimeline } from './ui/timeline.ts';

/** This tab's storage, or null where the browser keeps it off. */
function tabStore(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Wires the playground to the page. `send` is where requests go: the anchor
 * serving this page, or one running inside the tab (the sandbox). Copied code
 * points at `codeOrigin`, as nothing else can reach an anchor in a tab.
 */
export function startPlayground(send: FetchLike, codeOrigin: string = location.origin): void {
  const $ = (id: string) => document.getElementById(id)!;
  const client = new RecordingClient(send);
  const pg = new Playground(client);
  const scenarios = new Scenarios(send, location.origin);
  const bench = new Bench({
    send,
    origin: location.origin,
    store: tabStore(),
    running: () => scenarios.running,
  });
  bench.begin(pg.session.keypair, pg.session.options, { keepHistory: true });
  const workbench = new Workbench(bench, scenarios, codeOrigin, (focus) => void showTerminal(focus));
  const runsUrl = `${document.body.dataset.site ?? ''}/runs`;
  let form: OptionsForm;

  const runAll = $('run-all') as HTMLButtonElement;
  const reset = $('reset') as HTMLButtonElement;

  const render = () => {
    renderSteps(
      $('steps'),
      pg,
      (id: StepId) => void start(id, () => pg.run(id)),
      (requestId) => workbench.openRequest(requestId),
    );
    renderSession($('session'), pg.session);
    renderTimeline($('timeline'), pg.session);
    renderOutcome($('outcome'), pg, client.exchanges.length, runsUrl, () => workbench.showGuide());
    const finished = pg.nextStep() === null;
    runAll.disabled = pg.running || finished;
    runAll.textContent = pg.running
      ? 'Running…'
      : finished
        ? 'All steps done'
        : pg.nextStep() === 'toml'
          ? 'Run all steps'
          : 'Run the rest';
    reset.disabled = pg.running;
  };
  const startOver = (o: Options) => {
    if (pg.running) return;
    pg.reset(o);
    bench.begin(pg.session.keypair, pg.session.options);
    renderForm();
  };
  const renderForm = () => {
    form = renderOptions($('options'), pg.session.options, pg.running, startOver);
  };
  /** Before the first step, takes whatever the form says, so a choice never goes unused. False when it has a mistake. */
  const ready = (first: StepId | null): boolean => {
    if (first !== 'toml' || !form.differs(pg.session.options)) return true;
    const wanted = form.read();
    if (wanted) startOver(wanted);
    return wanted !== null;
  };
  const start = async (first: StepId | null, run: () => Promise<unknown>) => {
    workbench.showGuide();
    if (!ready(first)) return;
    await run();
    if (scenarios.running) await scenarios.refresh();
  };
  let terminal: ReturnType<typeof openTerminal> | null = null;
  /** Fetches the terminal the first time. */
  const showTerminal = async (focus: boolean) => {
    try {
      if (!terminal) {
        // Built as a file of its own, next to this one.
        const at = new URL('./terminal.js', import.meta.url).href;
        const made = (await import(at)) as { openTerminal: typeof openTerminal };
        terminal ??= made.openTerminal($('terminal'), {
          bench,
          scenarios,
          codeOrigin,
          guided: {
            next: () => {
              const id = pg.nextStep();
              return id && stepInfo(id).title;
            },
            run: async () => {
              const id = pg.nextStep();
              if (!id || !ready(id)) return null;
              const result = await pg.run(id);
              if (scenarios.running) await scenarios.refresh();
              return result;
            },
            restart: () => startOver(pg.session.options),
          },
          open: (id) => workbench.openRequest(id),
        });
      }
      if (focus) terminal.focus();
    } catch {
      $('terminal').textContent = 'The terminal didn’t load. Open this tab again to retry.';
    }
  };
  const renderAnchor = () => {
    const { running } = scenarios;
    const pick = () => {
      workbench.showSide('scenarios');
      workbench.showArea('side');
    };
    fill(
      $('anchor-state'),
      running
        ? h('span', {}, 'The anchor: ', h('b', {}, running.name))
        : h('span', {}, 'The anchor works as it should'),
      running
        ? h('button', { type: 'button', class: 'btn', onclick: () => void scenarios.choose(null) }, 'Stop it')
        : h('button', { type: 'button', class: 'btn', onclick: pick }, 'Make it fail'),
    );
    $('anchor-state').classList.toggle('is-on', running !== null);
  };

  pg.onChange(render);
  client.onExchange((e) => {
    bench.takeGuided(e);
    render();
  });
  scenarios.onChange(renderAnchor);
  runAll.addEventListener('click', () => void start(pg.nextStep(), () => pg.runAll()));
  reset.addEventListener('click', () => {
    const wanted = form.read();
    if (wanted) startOver(wanted);
    else workbench.showGuide();
  });

  renderForm();
  render();
  renderAnchor();
  void scenarios.refresh();
  // It may have been changed from elsewhere meanwhile, by the extension or another tab.
  addEventListener('focus', () => void scenarios.refresh());
}

/** Runs `fn` once the page is ready. */
export function whenReady(fn: () => void): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
  else fn();
}
