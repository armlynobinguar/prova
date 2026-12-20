import { h } from '@prova/playground/dom';
import type { Mark } from '../log/rows.ts';
import type { ScenarioInfo, ScenarioView } from '../shared/view.ts';

/** The small hallmark beside a call: lime when struck, coral and scored through when not. The word is for screen readers. */
export function stamp(ok: boolean): HTMLElement {
  return h(
    'span',
    { class: `stamp ${ok ? 'is-struck' : 'is-refused'}` },
    h('span', { class: 'sr' }, ok ? 'Right' : 'Problem'),
  );
}

const STATE = { struck: 'all right', refused: 'has a problem', none: 'no calls yet' };

export function marks(list: readonly Mark[]): HTMLElement {
  return h(
    'ul',
    { class: 'marks', 'aria-label': 'Each SEP in this tab' },
    ...list.map((m) =>
      h(
        'li',
        { class: `mark is-${m.state}`, title: `${m.sep}: ${STATE[m.state]}` },
        m.code,
        h('span', { class: 'sr' }, `: ${STATE[m.state]}`),
      ),
    ),
  );
}

/**
 * Makes `els` the children of `root`, leaving those already in place alone: an
 * element taken out and put back mid-click loses the click.
 */
export function place(root: Element, els: readonly Element[]): void {
  els.forEach((el, i) => {
    if (root.children[i] !== el) root.insertBefore(el, root.children[i] ?? null);
  });
  while (root.children.length > els.length) root.lastElementChild!.remove();
}

/** Keeps focus where it was across a redraw, matching elements by their data-key. */
export function keepFocus(root: HTMLElement, draw: () => void): void {
  const key = root.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.key
    : undefined;
  draw();
  if (key) root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

/** What a window says when the extension itself doesn't answer. */
export function noAnswer(about: string, then: string): HTMLElement {
  return h(
    'div',
    { class: 'notice', role: 'alert' },
    h('p', {}, h('strong', {}, `Prova can’t see ${about}.`)),
    h('p', { class: 'quiet' }, then),
  );
}

interface ScenarioActions {
  start: (id: string) => void;
  stop: () => void;
  retry: () => void;
}

/** The anchor's scenarios by group, the running one first, or why the anchor can't be reached. */
export function scenarioList(view: ScenarioView | null, act: ScenarioActions): HTMLElement {
  if (!view) return h('p', { class: 'empty' }, 'Asking your anchor…');
  if (!view.ok) {
    return h(
      'div',
      { class: 'notice' },
      h('p', { role: 'alert' }, view.error),
      h(
        'p',
        { class: 'quiet' },
        'Start it with npx useprova anchor, or change its address on the welcome page.',
      ),
      h('button', { type: 'button', class: 'btn', onclick: act.retry }, 'Try again'),
    );
  }
  const active = view.scenarios.find((s) => s.id === view.active?.id);
  const groups = [...new Set(view.scenarios.map((s) => s.group))];
  return h(
    'div',
    { class: 'scenarios' },
    active &&
      h(
        'div',
        { class: 'running', role: 'status' },
        h('p', {}, h('strong', {}, active.name), ' is running. A good app ', active.expect, '.'),
        h('button', { type: 'button', class: 'btn', 'data-key': 'stop', onclick: act.stop }, 'Stop'),
      ),
    ...groups.map((group) =>
      h(
        'section',
        {},
        h('h3', { class: 'eyebrow' }, group),
        ...view.scenarios.filter((s) => s.group === group).map((s) => scenarioButton(s, active, act.start)),
      ),
    ),
  );
}

function scenarioButton(s: ScenarioInfo, active: ScenarioInfo | undefined, start: (id: string) => void) {
  return h(
    'button',
    {
      type: 'button',
      class: 'scenario',
      'data-key': s.id,
      'aria-pressed': String(s.id === active?.id),
      onclick: () => start(s.id),
    },
    h('strong', {}, s.name),
    h('span', {}, `Prova ${s.does}`),
  );
}
