import { RecordingClient, type FetchLike } from './flow/exchange.ts';
import { Playground } from './flow/runner.ts';
import type { Options } from './flow/session.ts';
import type { StepId } from './flow/steps.ts';
import { renderInspector } from './ui/inspector.ts';
import { renderOptions, type OptionsForm } from './ui/options-view.ts';
import { renderOutcome } from './ui/outcome.ts';
import { renderSession } from './ui/session-view.ts';
import { renderSteps } from './ui/steps-view.ts';
import { renderTimeline } from './ui/timeline.ts';

/**
 * Wires the playground to the page. `send` is where requests go: the anchor
 * serving this page, or one running inside the tab (the sandbox).
 */
export function startPlayground(send: FetchLike, curlOrigin: string = location.origin): void {
  const $ = (id: string) => document.getElementById(id)!;
  const client = new RecordingClient(send);
  const pg = new Playground(client);
  const open = new Set<number>();
  const runsUrl = `${document.body.dataset.site ?? ''}/runs`;
  let form: OptionsForm;

  const runAll = $('run-all') as HTMLButtonElement;
  const reset = $('reset') as HTMLButtonElement;

  const render = () => {
    renderSteps($('steps'), pg, (id: StepId) => void start(id, () => pg.run(id)));
    renderSession($('session'), pg.session);
    renderTimeline($('timeline'), pg.session);
    renderInspector($('inspector'), client.exchanges, open, curlOrigin);
    renderOutcome($('outcome'), pg, client.exchanges.length, runsUrl);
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
    open.clear();
    pg.reset(o);
    renderForm();
  };
  const renderForm = () => {
    form = renderOptions($('options'), pg.session.options, pg.running, startOver);
  };
  /** Runs from `first`. The first step takes whatever the form says, so a choice never goes unused. */
  const start = async (first: StepId | null, run: () => Promise<unknown>) => {
    if (first === 'toml' && form.differs(pg.session.options)) {
      const wanted = form.read();
      if (!wanted) return;
      startOver(wanted);
    }
    await run();
  };

  pg.onChange(render);
  client.onExchange(render);
  runAll.addEventListener('click', () => void start(pg.nextStep(), () => pg.runAll()));
  reset.addEventListener('click', () => {
    const wanted = form.read();
    if (wanted) startOver(wanted);
  });

  renderForm();
  render();
}

/** Runs `fn` once the page is ready. */
export function whenReady(fn: () => void): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
  else fn();
}
