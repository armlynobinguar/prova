import type { Playground } from '../flow/runner.ts';
import { STEPS } from '../flow/steps.ts';
import { fill, h } from './dom.ts';

/** Where the walkthrough stands, in one line beside the buttons, with what to do next once it ends. */
export function renderOutcome(
  root: HTMLElement,
  pg: Playground,
  requests: number,
  runsUrl: string,
  showGuide: () => void,
): void {
  const done = STEPS.filter((s) => ['done', 'skipped'].includes(pg.status[s.id].state)).length;
  const at = STEPS.findIndex((s) => ['failed', 'running'].includes(pg.status[s.id].state));
  const step = STEPS[at];
  const state = step ? pg.status[step.id] : null;

  if (step && state?.state === 'failed' && state.result && !state.result.ok) {
    fill(
      root,
      h('span', { class: 'pip is-refused', 'aria-hidden': 'true' }),
      h('p', {}, h('b', {}, `Stopped at step ${at + 1}: ${step.title}. `), state.result.error),
      h('a', { href: `#step-${step.id}`, onclick: showGuide }, 'See the step'),
    );
  } else if (step) {
    fill(root, h('p', {}, `Step ${at + 1} of ${STEPS.length}: ${step.title}`));
  } else if (done === STEPS.length) {
    const last = pg.status.watch.result;
    fill(
      root,
      h('span', { class: 'pip is-struck', 'aria-hidden': 'true' }),
      h(
        'p',
        {},
        h('b', {}, 'The transfer completed. '),
        last?.ok ? `${sentence(last.summary)}, in ${requests} requests.` : null,
      ),
      h('a', { href: runsUrl }, 'See an app face all 14 scenarios'),
    );
  } else {
    fill(
      root,
      h(
        'p',
        {},
        done === 0 ? 'Eight steps, a few seconds. No sign-up.' : `${done} of ${STEPS.length} steps done`,
      ),
    );
  }
}

/** "completed: the receiver got 5800 PHP" → "The receiver got 5800 PHP" */
function sentence(summary: string): string {
  const text = summary.replace(/^completed: /, '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
