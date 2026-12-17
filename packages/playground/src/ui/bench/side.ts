import { failed } from '@prova/checks';
import type { Bench } from '../../bench/bench.ts';
import { COLLECTION, fillerOf, requestById } from '../../bench/collection.ts';
import type { Entry } from '../../bench/history.ts';
import type { Scenarios } from '../../bench/scenarios.ts';
import type { Variable } from '../../bench/variables.ts';
import { fill, h } from '../dom.ts';
import { shortPath, statusClass } from '../format.ts';

/** A verdict on one exchange: coral when it broke a rule or got no answer, lime when it is fine. */
export function pip(e: Entry): HTMLElement {
  const bad = e.status === 0 || failed(e.checks ?? []);
  return h('span', { class: `pip is-${bad ? 'refused' : 'struck'}`, 'aria-hidden': 'true' });
}

export const clock = (at: number) => new Date(at).toLocaleTimeString();

/** The requests of a transfer as a tree: arrows move, Enter opens. */
export class CollectionTree {
  private readonly items: HTMLElement[] = [];
  private readonly marks = new Map<string, HTMLElement>();

  constructor(
    private readonly root: HTMLElement,
    private readonly bench: Bench,
    private readonly open: (requestId: string) => void,
  ) {
    const groups = COLLECTION.map((g) => {
      const inside = h('ul', { role: 'group' }, ...g.requests.map((r) => this.leaf(r.id)));
      const top = h(
        'li',
        {
          role: 'treeitem',
          class: 'tree-group',
          'aria-expanded': 'true',
          'aria-label': g.name,
          tabindex: -1,
        },
        h(
          'span',
          { class: 'tree-name', onclick: (e) => this.toggle((e.target as Element).closest('li')!) },
          g.name,
        ),
        inside,
      );
      return top;
    });
    fill(root, h('ul', { role: 'tree', 'aria-label': 'Requests of a transfer' }, ...groups));
    this.items = [...root.querySelectorAll<HTMLElement>('[role=treeitem]')];
    this.items[0]!.tabIndex = 0;
    root.addEventListener('keydown', (e) => this.onKey(e));
    root.addEventListener('focusin', (e) => {
      const item = (e.target as Element).closest<HTMLElement>('[role=treeitem]');
      if (item) for (const el of this.items) el.tabIndex = el === item ? 0 : -1;
    });
  }

  private leaf(id: string): HTMLElement {
    const r = requestById(id)!;
    const mark = h('span', { class: 'tree-mark' });
    this.marks.set(id, mark);
    return h(
      'li',
      {
        role: 'treeitem',
        class: 'tree-leaf',
        'data-id': id,
        tabindex: -1,
        onclick: () => this.open(id),
      },
      h('span', { class: 'method' }, r.method),
      h('span', { class: 'tree-title' }, r.title),
      mark,
    );
  }

  update(active: string | null): void {
    for (const el of this.items) {
      const { id } = el.dataset;
      if (!id) continue;
      el.setAttribute('aria-selected', String(id === active));
      const last = this.bench.history.lastOf(id);
      const edited = this.bench.history.draft(id) !== undefined;
      fill(
        this.marks.get(id)!,
        edited && h('span', { class: 'edited' }, 'edited'),
        last &&
          h('span', { class: `code code-${statusClass(last.status || 500)}` }, String(last.status || '—')),
        last && pip(last),
      );
    }
  }

  private toggle(group: HTMLElement, open = group.getAttribute('aria-expanded') !== 'true'): void {
    group.setAttribute('aria-expanded', String(open));
    group.querySelector<HTMLElement>('[role=group]')!.hidden = !open;
  }

  private onKey(e: KeyboardEvent): void {
    const item = e.target as HTMLElement;
    if (item.getAttribute('role') !== 'treeitem') return;
    const shown = this.items.filter((el) => !el.closest('[hidden]'));
    const i = shown.indexOf(item);
    const isGroup = item.hasAttribute('aria-expanded');
    const isOpen = item.getAttribute('aria-expanded') === 'true';
    let to: HTMLElement | null | undefined;
    if (e.key === 'ArrowDown') to = shown[i + 1];
    else if (e.key === 'ArrowUp') to = shown[i - 1];
    else if (e.key === 'Home') to = shown[0];
    else if (e.key === 'End') to = shown.at(-1);
    else if (e.key === 'ArrowRight' && isGroup) {
      if (isOpen) to = shown[i + 1];
      else this.toggle(item, true);
    } else if (e.key === 'ArrowLeft') {
      if (isGroup && isOpen) this.toggle(item, false);
      else if (!isGroup) to = item.parentElement!.closest<HTMLElement>('[role=treeitem]');
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (isGroup) this.toggle(item);
      else this.open(item.dataset.id!);
    } else return;
    e.preventDefault();
    to?.focus();
  }
}

/** Everything sent, newest first. */
export function renderHistory(
  root: HTMLElement,
  entries: readonly Entry[],
  act: { open: (e: Entry) => void; clear: () => void },
): void {
  if (entries.length === 0) {
    fill(
      root,
      h(
        'p',
        { class: 'empty' },
        'Every request you send is kept here until you close the tab, without its token.',
      ),
    );
    return;
  }
  fill(
    root,
    h(
      'div',
      { class: 'side-head' },
      h('span', {}, `${entries.length} sent`),
      h('button', { type: 'button', class: 'link', onclick: act.clear }, 'Clear history'),
    ),
    h(
      'ul',
      { class: 'history' },
      ...entries.map((e) => {
        const { pathname, search } = new URL(e.url);
        return h(
          'li',
          {},
          h(
            'button',
            { type: 'button', class: 'exchange', onclick: () => act.open(e) },
            pip(e),
            h('span', { class: 'method' }, e.method),
            h('span', { class: 'path', title: e.url }, shortPath(pathname + search)),
            h('span', { class: `code code-${statusClass(e.status || 500)}` }, String(e.status || '—')),
            h('span', { class: 'when' }, `${e.title} · ${clock(e.at)}`),
          ),
        );
      }),
    ),
  );
}

/** Where a value came from, or who fills it while it is empty. */
export function sourceOf(v: Variable, open: (requestId: string) => void): (Node | string)[] {
  const link = (id: string) =>
    h('button', { type: 'button', class: 'link', onclick: () => open(id) }, requestById(id)!.title);
  if (v.value === '') {
    const filler = fillerOf(v.name);
    if (v.why) return [v.why];
    return filler ? ['Empty. Filled by ', link(filler.id)] : ['Empty. Type a value'];
  }
  if (v.from === 'you') return ['Set by you'];
  return v.from ? ['From ', link(v.from)] : [v.about];
}

/** The shared values: each editable, the empty ones marked. Rows stay put, so typing is never interrupted. */
export class VariablesView {
  private readonly rows = new Map<string, { row: HTMLElement; input: HTMLInputElement; note: HTMLElement }>();

  constructor(
    private readonly root: HTMLElement,
    private readonly bench: Bench,
    private readonly open: (requestId: string) => void,
    private readonly copy: (button: HTMLButtonElement, text: string) => void,
  ) {
    fill(
      root,
      h('p', { class: 'side-note' }, 'Write {{name}} in any request to use one. Answers fill them in.'),
    );
  }

  update(): void {
    for (const v of this.bench.vars.list()) {
      const { row, input, note } = this.rows.get(v.name) ?? this.make(v);
      row.classList.toggle('is-empty', v.value === '');
      if (input !== document.activeElement) input.value = v.value;
      fill(note, ...sourceOf(v, this.open));
    }
    for (const [name, { row }] of this.rows)
      if (!this.bench.vars.get(name)) {
        row.remove();
        this.rows.delete(name);
      }
  }

  private make(v: Variable) {
    const input = h('input', {
      id: `var-${v.name}`,
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'empty',
      'aria-describedby': `var-${v.name}-note`,
      onchange: () => this.bench.setVariable(v.name, input.value.trim()),
    });
    const copy = h('button', { type: 'button', class: 'link', 'aria-label': `Copy ${v.name}` }, 'Copy');
    copy.addEventListener('click', () => this.copy(copy, input.value));
    const note = h('p', { class: 'var-note', id: `var-${v.name}-note` });
    const row = h(
      'div',
      { class: 'var' },
      h('label', { for: input.id, title: v.about }, v.name),
      copy,
      input,
      note,
    );
    this.root.append(row);
    const made = { row, input, note };
    this.rows.set(v.name, made);
    return made;
  }
}

/** The request that shows a scenario best. */
const SHOWS: Record<string, string> = {
  'sep1.toml': 'toml',
  'sep10.challenge': 'challenge',
  'sep10.jwt-expires': 'token',
  'sep10.wrong-network': 'challenge',
  'sep10.bad-signature': 'challenge',
  'sep12.needs-info': 'sender-status',
  'sep12.rejected': 'sender-status',
  'sep38.quote-expires': 'quote',
  'sep38.pair-declined': 'quote',
  'sep31.happy-path': 'status',
  'sep31.duplicate-callback': 'callback',
  'sep31.refund': 'status',
  'sep31.memo-mismatch': 'pay',
  'sep31.anchor-5xx': 'transfer',
};

/** Every way the anchor can fail, one at a time. */
export function renderScenarios(
  root: HTMLElement,
  scenarios: Scenarios,
  act: { choose: (id: string | null) => void; open: (requestId: string) => void },
): void {
  const { list, problem } = scenarios.state;
  const { running } = scenarios;
  const focused = (document.activeElement as HTMLElement | null)?.dataset.scenario;
  const option = (id: string | null, name: string, does: string) =>
    h(
      'button',
      {
        type: 'button',
        class: 'scenario',
        'data-scenario': id ?? 'none',
        'aria-pressed': String((running?.id ?? null) === id),
        onclick: () => act.choose(id),
      },
      h('strong', {}, name),
      h('span', {}, does),
    );
  const shows = requestById(SHOWS[running?.id ?? ''] ?? null);
  fill(
    root,
    h('p', { class: 'side-note' }, 'Pick how the anchor should fail, then send a request or run all steps.'),
    problem &&
      h('p', { class: 'field-error', role: 'alert' }, `The anchor’s scenarios can’t be used: ${problem}`),
    running &&
      shows &&
      h(
        'p',
        { class: 'side-note try', role: 'status' },
        `“${running.name}” is on. See it in `,
        h('button', { type: 'button', class: 'link', onclick: () => act.open(shows.id) }, shows.title),
      ),
    option(null, 'None', 'The anchor works as it should'),
    ...[...new Set(list.map((s) => s.group))].flatMap((group) => [
      h('h3', { class: 'side-group' }, group),
      ...list.filter((s) => s.group === group).map((s) => option(s.id, s.name, `Prova ${s.does}`)),
    ]),
  );
  if (focused) root.querySelector<HTMLElement>(`[data-scenario="${CSS.escape(focused)}"]`)?.focus();
}
