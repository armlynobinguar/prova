import { RecordingClient, type FetchLike } from './flow/exchange.ts';
import { Playground } from './flow/runner.ts';
import type { StepId } from './flow/steps.ts';
import { renderInspector } from './ui/inspector.ts';
import { renderOptions } from './ui/options-view.ts';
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

  const runAll = $('run-all') as HTMLButtonElement;
  const reset = $('reset') as HTMLButtonElement;

  const render = () => {
    renderSteps($('steps'), pg, (id: StepId) => void pg.run(id));
    renderSession($('session'), pg.session);
    renderTimeline($('timeline'), pg.session);
    renderInspector($('inspector'), client.exchanges, open, curlOrigin);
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
  const renderForm = () =>
    renderOptions($('options'), pg.session.options, pg.running, (o) => {
      pg.reset(o);
      open.clear();
      renderForm();
    });

  pg.onChange(render);
  client.onExchange(render);
  runAll.addEventListener('click', () => void pg.runAll());
  reset.addEventListener('click', () => {
    pg.reset();
    open.clear();
  });

  renderForm();
  render();
}

/** Runs `fn` once the page is ready. */
export function whenReady(fn: () => void): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
  else fn();
}
