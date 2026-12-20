import { fill, h } from '@prova/playground/dom';
import type { CatalogEntry, DashboardStatus } from '@prova/runner/dashboard';
import { STEP_TEMPLATES } from '../model/draft.ts';
import { hrefOf } from '../route.ts';
import { command, eyebrow } from './parts.ts';

export interface EditorState {
  /** The route the text was opened for, so a new route starts a new draft. */
  opened: string | null;
  text: string;
  /** Null until checked; empty when the scenario holds. */
  problems: string[] | null;
  /** Said after saving or deleting. */
  said: string | null;
  busy: boolean;
}

export interface EditorView {
  status: DashboardStatus;
  state: EditorState;
  /** Yours, to open instead. */
  yours: CatalogEntry[];
  /** The id in the text, when it is one of yours already saved. */
  savedId: string | null;
}

export interface EditorActions {
  input: (text: string) => void;
  addStep: (step: unknown) => void;
  save: (run: boolean) => void;
  remove: (id: string) => void;
}

/** What the check found, drawn in place so typing isn't interrupted. */
export function renderProblems(el: Element, problems: string[] | null): void {
  if (problems === null) return fill(el, h('p', { class: 'dim' }, 'Checking…'));
  if (problems.length === 0)
    return fill(el, h('p', { class: 'ok' }, 'It holds. Save it and every run includes it.'));
  fill(
    el,
    h('p', { class: 'bad' }, problems.length === 1 ? '1 thing to fix' : `${problems.length} things to fix`),
    h('ul', { class: 'problems' }, ...problems.map((p) => h('li', {}, p))),
  );
}

/** Write a scenario as JSON, checked as you type, and save it next to the core ones. */
export function editorPage(v: EditorView, act: EditorActions): HTMLElement {
  const { status, state, yours, savedId } = v;
  if (status.mode !== 'live')
    return h(
      'div',
      { class: 'runs' },
      h(
        'section',
        { class: 'state' },
        eyebrow('On your machine'),
        h('h1', { tabindex: -1 }, 'Write scenarios in your dashboard'),
        h(
          'p',
          {},
          'Scenarios you write are kept with your project, in .prova/scenarios, and run next to the core ones.',
        ),
        command('npx useprova dashboard my-app.ts'),
      ),
    );
  const problems = h('div', { id: 'draft-problems', class: 'draft-problems', 'aria-live': 'polite' });
  renderProblems(problems, state.problems);
  const holds = state.problems !== null && state.problems.length === 0;
  const canRun = status.app !== null && status.job?.state !== 'running';
  return h(
    'div',
    { class: 'runs' },
    h(
      'section',
      { class: 'headline' },
      h(
        'div',
        {},
        h('h1', { tabindex: -1 }, savedId ? 'Change a scenario' : 'Write a scenario'),
        h(
          'p',
          {},
          'The same JSON the core scenarios are made of: when each step fires, and what it changes on the anchor. Borrow a core scenario’s check with checkAs, or the app passes if it finishes without throwing.',
        ),
      ),
    ),
    state.said && h('p', { class: 'notice', role: 'status' }, state.said),
    h(
      'div',
      { class: 'split split-main-first' },
      h(
        'section',
        { class: 'editor', 'aria-label': 'Scenario' },
        h(
          'div',
          { class: 'add-step', role: 'group', 'aria-label': 'Add a step' },
          h('span', { class: 'mono dim' }, 'Add a step'),
          ...STEP_TEMPLATES.map((t) =>
            h(
              'button',
              { type: 'button', class: 'btn btn-small', onclick: () => act.addStep(t.step) },
              t.label,
            ),
          ),
        ),
        h('label', { for: 'draft', class: 'sr-only' }, 'Scenario JSON'),
        h(
          'textarea',
          {
            id: 'draft',
            spellcheck: 'false',
            autocomplete: 'off',
            autocapitalize: 'off',
            rows: 26,
            'aria-describedby': 'draft-problems',
            oninput: (e) => act.input((e.target as HTMLTextAreaElement).value),
          },
          state.text,
        ),
        problems,
        h(
          'div',
          { class: 'actions' },
          h(
            'button',
            {
              type: 'button',
              id: 'save-scenario',
              class: 'btn btn-go',
              disabled: state.busy || !holds,
              onclick: () => act.save(false),
            },
            'Save',
          ),
          status.app &&
            h(
              'button',
              {
                type: 'button',
                id: 'save-run-scenario',
                class: 'btn',
                disabled: state.busy || !holds || !canRun,
                onclick: () => act.save(true),
              },
              `Save and run ${status.app.name}`,
            ),
          savedId &&
            h(
              'button',
              {
                type: 'button',
                id: 'delete-scenario',
                class: 'btn btn-bad',
                disabled: state.busy,
                onclick: () => act.remove(savedId),
              },
              'Delete',
            ),
        ),
      ),
      h(
        'aside',
        {},
        h(
          'section',
          { class: 'card' },
          eyebrow('Your scenarios'),
          yours.length === 0
            ? h('p', { class: 'dim' }, 'None yet. Copy a core one from Scenarios, or start from this one.')
            : h(
                'ul',
                {},
                ...yours.map((s) =>
                  h(
                    'li',
                    {},
                    h(
                      'a',
                      {
                        href: hrefOf({ page: 'editor', from: s.id }),
                        'aria-current': s.id === savedId ? 'page' : undefined,
                      },
                      h('b', {}, s.name),
                      h('span', { class: 'mono dim' }, s.id),
                    ),
                  ),
                ),
              ),
          h('a', { class: 'btn btn-small', href: hrefOf({ page: 'editor', from: null }) }, 'Start a new one'),
        ),
        reference(),
      ),
    ),
  );
}

function reference(): HTMLElement {
  const row = (term: string, text: string) => [h('dt', { class: 'mono' }, term), h('dd', {}, text)];
  return h(
    'section',
    { class: 'card' },
    eyebrow('When a step fires'),
    h(
      'dl',
      { class: 'ref' },
      ...row('{ "on": "start" }', 'as the scenario starts'),
      ...row(
        '{ "on": "request", "path", "method"?, "nth"? }',
        'on the nth matching request, before it is answered',
      ),
      ...row('{ "on": "status", "status" }', 'when a SEP-31 transaction reaches it'),
      ...row('{ "on": "after", "seconds" }', 'that long after the start'),
    ),
    eyebrow('What it does'),
    h(
      'dl',
      { class: 'ref' },
      ...row('{ "set": "auth", "to": {…} }', 'jwtTtlSeconds, challengeNetwork, wrongSigningKey'),
      ...row('{ "set": "kyc", "to": {…} }', 'processingSeconds, outcome, rejectFields, extraRequired, …'),
      ...row('{ "set": "market", "to": {…} }', 'quoteTtlSeconds, feeBps, declinedPairs, assets'),
      ...row('{ "set": "sep31", "to": {…} }', 'deliverySeconds, payout, amountMismatch, callbackCopies, …'),
      ...row('{ "set": "faults", "to": {…} }', 'latencyMs'),
      ...row('{ "outage": { "seconds", "paths"?, "status"? } }', 'answers 5xx for a while'),
    ),
  );
}
