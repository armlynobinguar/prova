import type { Playground } from '../flow/runner.ts';
import { STEPS } from '../flow/steps.ts';
import { fill, h } from './dom.ts';
import { STATE_LABEL } from './format.ts';

/** The eight steps, each with its SEP, what it does, its result and a button to run it. */
export function renderSteps(
  root: HTMLElement,
  pg: Playground,
  onRun: (id: (typeof STEPS)[number]['id']) => void,
): void {
  const next = pg.nextStep();
  const items = STEPS.map((step, i) => {
    const { state, result } = pg.status[step.id];
    const runnable = pg.canRun(step.id);
    const label = state === 'idle' ? 'Run' : state === 'failed' ? 'Try again' : 'Run again';
    return h(
      'li',
      {
        id: `step-${step.id}`,
        class: `step is-${state}${step.id === next ? ' is-next' : ''}`,
        'aria-current': step.id === next ? 'step' : undefined,
      },
      h('span', { class: 'step-n', 'aria-hidden': 'true' }, String(i + 1)),
      h(
        'div',
        { class: 'step-body' },
        h(
          'div',
          { class: 'step-head' },
          h('h3', {}, step.title),
          h('span', { class: 'sep' }, step.sep),
          h('span', { class: `state state-${state}` }, STATE_LABEL[state]),
        ),
        h('p', { class: 'does' }, step.does),
        result &&
          h(
            'p',
            { class: result.ok ? 'result' : 'result result-bad' },
            result.ok ? result.summary : result.error,
          ),
        result && !result.ok && result.hint && h('p', { class: 'hint' }, result.hint),
        h('p', { class: 'check' }, h('b', {}, 'In your app: '), step.check),
      ),
      h(
        'button',
        {
          class: 'btn btn-step',
          disabled: !runnable || state === 'running',
          onclick: () => onRun(step.id),
          'aria-label': `${label}: ${step.title}`,
        },
        label,
      ),
    );
  });
  fill(root, h('ol', { class: 'steps' }, ...items));
}
