import type { Bench } from '../../bench/bench.ts';
import { build, takesBody, urlOf, type Problem } from '../../bench/build.ts';
import { curlFor, planFor, scriptFor, startsLate, testFor } from '../../bench/code.ts';
import { fillerOf, requestById, sameDraft, wordsOf, type Draft, type Pair } from '../../bench/collection.ts';
import { jsonProblem, tidyJson } from '../../bench/json.ts';
import type { Scenarios } from '../../bench/scenarios.ts';
import { namesIn } from '../../bench/variables.ts';
import { fill, h } from '../dom.ts';
import { Tabs } from '../tabs.ts';
import { checkList } from './answer.ts';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
type Section = 'params' | 'headers' | 'body' | 'checks' | 'code';
type Language = 'curl' | 'script' | 'test';

export interface EditorOptions {
  key: string;
  title: string;
  requestId: string | null;
  draft: Draft;
  /** Where copied code should point: this anchor, or one of your own when this one lives in the tab. */
  codeOrigin: string;
  bench: Bench;
  scenarios: Scenarios;
  send: () => void;
  /** The draft changed, or went back to how the collection has it. */
  edited: () => void;
  open: (requestId: string) => void;
  /** Sends the requests that fill what is missing. */
  fillIn: (names: string[]) => void;
  copy: (button: HTMLButtonElement, text: string) => void;
}

/** One request, open for editing. Built once per tab and updated in place, so typing is never interrupted. */
export class Editor {
  readonly el: HTMLElement;
  private section: Section = 'body';
  private language: Language = 'curl';
  private problem: Problem | null = null;
  private readonly url: HTMLInputElement;
  private readonly method: HTMLSelectElement;
  private readonly body: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly resolved = h('p', { class: 'resolved' });
  private readonly needs = h('div', { class: 'needs', hidden: true });
  private readonly alert = h('p', { class: 'field-error', role: 'alert' });
  private readonly reset: HTMLButtonElement;
  private readonly row: HTMLElement;
  private readonly tabs: Tabs;
  private readonly panels: Record<Section, HTMLElement>;
  private readonly bodyProblem = h('p', { class: 'field-error body-problem' });

  constructor(private readonly o: EditorOptions) {
    const { key, draft } = o;
    const template = requestById(o.requestId);
    this.section = draft.body ? 'body' : draft.params.length > 0 ? 'params' : 'headers';
    this.method = h(
      'select',
      {
        id: `method-${key}`,
        class: 'method-pick',
        'aria-label': 'Method',
        onchange: () => this.change(() => (draft.method = this.method.value)),
      },
      ...METHODS.map((m) => h('option', { value: m, selected: m === draft.method }, m)),
    );
    this.url = h('input', {
      id: `url-${key}`,
      class: 'url',
      'aria-label': 'URL',
      'aria-describedby': `resolved-${key}`,
      autocomplete: 'off',
      spellcheck: 'false',
      value: draft.url,
      oninput: () => this.change(() => (draft.url = this.url.value)),
    });
    this.resolved.id = `resolved-${key}`;
    this.sendButton = h(
      'button',
      { type: 'submit', class: 'btn btn-go', title: 'Ctrl or ⌘ + Enter' },
      'Send',
    );
    this.body = h('textarea', {
      id: `body-${key}`,
      class: 'json',
      'aria-label': 'Body, as JSON',
      'aria-describedby': `body-problem-${key}`,
      spellcheck: 'false',
      autocomplete: 'off',
      autocapitalize: 'off',
      rows: 10,
      oninput: () => this.change(() => (draft.body = this.body.value)),
    });
    this.body.value = draft.body;
    this.bodyProblem.id = `body-problem-${key}`;
    this.reset = h(
      'button',
      { type: 'button', class: 'link', hidden: true, onclick: () => this.restore() },
      'Undo your edits',
    );
    this.row = h('div', { class: 'tabs tabs-small', id: `sections-${key}`, 'aria-label': 'The request' });
    this.tabs = new Tabs(this.row, (id) => {
      this.section = id as Section;
      this.update();
    });
    const panel = (s: Section) =>
      h('div', {
        role: 'tabpanel',
        class: 'section',
        id: `${s}-${key}`,
        'aria-labelledby': `tab-sections-${key}-${s}`,
      });
    this.panels = {
      params: panel('params'),
      headers: panel('headers'),
      body: panel('body'),
      checks: panel('checks'),
      code: panel('code'),
    };
    this.drawPairs('params');
    this.drawPairs('headers');
    const tidy = h('button', { type: 'button', class: 'link', onclick: () => this.tidy() }, 'Tidy the JSON');
    fill(this.panels.body, this.body, h('div', { class: 'body-foot' }, this.bodyProblem, tidy));
    this.el = h(
      'form',
      {
        class: 'editor',
        novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          o.send();
        },
      },
      h(
        'div',
        { class: 'editor-head' },
        h('h1', {}, o.title),
        template && h('span', { class: 'sep' }, template.sep),
        this.reset,
      ),
      template && h('p', { class: 'about' }, template.about),
      h('div', { class: 'line' }, this.method, this.url, this.sendButton),
      this.resolved,
      this.needs,
      this.alert,
      this.row,
      ...Object.values(this.panels),
    );
  }

  /** Why the last Send didn't go out, or null. Goes to the place to fix. */
  stopped(problem: Problem | null): void {
    this.problem = problem;
    if (problem?.kind === 'json') {
      this.section = 'body';
      this.update();
      const before = this.body.value
        .split('\n')
        .slice(0, problem.line - 1)
        .join('\n');
      const at = before.length + (problem.line > 1 ? 1 : 0) + problem.column - 1;
      this.body.focus();
      this.body.setSelectionRange(at, at);
    } else this.update();
  }

  sending(on: boolean): void {
    this.sendButton.disabled = on;
    this.sendButton.textContent = on ? 'Sending…' : 'Send';
  }

  private change(edit: () => void): void {
    edit();
    this.problem = null;
    this.o.edited();
    this.update();
  }

  private restore(): void {
    const template = requestById(this.o.requestId);
    if (!template) return;
    this.change(() => {
      const { draft } = this.o;
      draft.method = this.method.value = template.method;
      draft.url = this.url.value = template.url;
      draft.body = this.body.value = template.body;
      for (const side of ['params', 'headers'] as const) {
        draft[side] = template[side].map((p) => ({ ...p }));
        this.drawPairs(side);
      }
    });
    this.url.focus();
  }

  private tidy(): void {
    const tidied = tidyJson(this.body.value);
    if (tidied === null) return this.body.focus();
    this.change(() => (this.o.draft.body = this.body.value = tidied));
  }

  /** The names and values of the params or headers, one to a row. */
  private drawPairs(side: 'params' | 'headers'): void {
    const list = this.o.draft[side];
    const one = side === 'params' ? 'param' : 'header';
    const row = (p: Pair, i: number) => {
      const field = (what: 'name' | 'value') => {
        const input = h('input', {
          'aria-label': `${one} ${i + 1} ${what}`,
          placeholder: what,
          autocomplete: 'off',
          spellcheck: 'false',
          value: p[what],
          oninput: () => this.change(() => (p[what] = input.value)),
        });
        return input;
      };
      const remove = () => {
        this.change(() => list.splice(list.indexOf(p), 1));
        this.drawPairs(side);
        this.panels[side].querySelector<HTMLElement>('.add')!.focus();
      };
      return h(
        'div',
        { class: 'pair' },
        field('name'),
        field('value'),
        h(
          'button',
          { type: 'button', class: 'remove', 'aria-label': `Remove ${one} ${i + 1}`, onclick: remove },
          '×',
        ),
      );
    };
    const add = () => {
      this.change(() => list.push({ name: '', value: '' }));
      this.drawPairs(side);
      this.panels[side].querySelector<HTMLElement>('.pair:last-of-type input')?.focus();
    };
    fill(
      this.panels[side],
      ...list.map(row),
      h('button', { type: 'button', class: 'link add', onclick: add }, `Add a ${one}`),
    );
  }

  /** Brings everything that depends on the draft, the variables or the scenario up to date. */
  update(): void {
    const { draft, bench, key } = this.o;
    const template = requestById(this.o.requestId);
    this.reset.hidden = !template || sameDraft(template, draft);
    const url = urlOf(draft, bench.valueOf);
    fill(this.resolved, ...markNames(url.text));
    this.drawNeeds();
    const wrong = draft.body.trim() === '' || !takesBody(draft.method) ? null : jsonProblem(draft.body);
    this.bodyProblem.textContent = wrong
      ? `Line ${wrong.line}, column ${wrong.column}: ${wrong.message}`
      : draft.body && !takesBody(draft.method)
        ? `A ${draft.method} is sent without a body.`
        : '';
    this.body.toggleAttribute('aria-invalid', wrong !== null);
    this.alert.textContent = this.problem ? this.say(this.problem) : '';

    const ahead = bench.ahead(draft);
    const bad = 'checks' in ahead ? (ahead.checks ?? []).filter((c) => c.ok === false).length : 0;
    const count = (n: number) => (n > 0 ? [h('span', { class: 'count' }, String(n))] : []);
    const named = (ps: Pair[]) => ps.filter((p) => p.name.trim() !== '').length;
    const item = (id: Section, ...label: (Node | string)[]) => ({ id, panel: `${id}-${key}`, label });
    this.tabs.set(
      [
        item('params', 'Params', ...count(named(draft.params))),
        item('headers', 'Headers', ...count(named(draft.headers))),
        item('body', 'Body', ...(wrong ? [h('span', { class: 'count is-bad' }, 'not JSON')] : [])),
        item('checks', 'Checks', ...(bad ? [h('span', { class: 'count is-bad' }, `${bad} broken`)] : [])),
        item('code', 'Copy as'),
      ],
      this.section,
    );
    for (const [s, panel] of Object.entries(this.panels)) panel.hidden = s !== this.section;
    if (this.section === 'checks') this.drawChecks(ahead);
    if (this.section === 'code') this.drawCode();
  }

  /** Names without a value, each with the request that fills it. */
  private drawNeeds(): void {
    const { bench, draft, open, fillIn } = this.o;
    const names = namesIn(wordsOf(draft)).filter((n) => bench.valueOf(n) === '');
    this.needs.hidden = names.length === 0;
    if (names.length === 0) return;
    const chain = bench.fillersFor(names);
    fill(
      this.needs,
      h(
        'ul',
        {},
        ...names.map((n) => {
          const why = bench.vars.get(n)?.why;
          const filler = fillerOf(n);
          return h(
            'li',
            {},
            h('code', { class: 'is-missing' }, `{{${n}}}`),
            ' is empty. ',
            why ? `${why} ` : null,
            filler
              ? h('button', { type: 'button', class: 'link', onclick: () => open(filler.id) }, filler.title)
              : h(
                  'button',
                  { type: 'button', class: 'link', onclick: () => open(`var:${n}`) },
                  'Type a value',
                ),
            filler ? ' fills it.' : null,
          );
        }),
      ),
      chain.length > 0 &&
        h(
          'button',
          { type: 'button', class: 'btn', onclick: () => fillIn(names) },
          chain.length === 1 ? 'Send that one first' : `Send the ${chain.length} requests that fill them`,
        ),
    );
  }

  private drawChecks(ahead: ReturnType<Bench['ahead']>): void {
    const intro = 'What the SEPs say of this request as it stands, before you send it.';
    const inside =
      'problem' in ahead
        ? h('p', { class: 'empty' }, `Nothing is checked yet. ${this.say(ahead.problem)}`)
        : ahead.checks === null
          ? h('p', { class: 'empty' }, 'No SEP has rules for this request.')
          : ahead.checks.length === 0
            ? h('p', { class: 'empty' }, 'Nothing to check before it is sent.')
            : checkList(ahead.checks);
    fill(this.panels.checks, h('p', { class: 'side-note' }, intro), inside);
  }

  private drawCode(): void {
    const { copy, key } = this.o;
    const languages: [Language, string][] = [
      ['curl', 'cURL'],
      ['script', 'TypeScript (fetch)'],
      ['test', 'A Prova test'],
    ];
    const { code, notes } = this.code();
    const button = h('button', { type: 'button', class: 'btn', disabled: code === null }, `Copy`);
    button.addEventListener('click', () => copy(button, code ?? ''));
    const focused = (document.activeElement as HTMLElement | null)?.id;
    fill(
      this.panels.code,
      h(
        'div',
        { class: 'code-head' },
        h(
          'div',
          { class: 'choices', role: 'radiogroup', 'aria-label': 'Copy as' },
          ...languages.map(([id, label]) => {
            const input = h('input', {
              type: 'radio',
              name: `language-${key}`,
              id: `language-${key}-${id}`,
              value: id,
              checked: id === this.language,
              onchange: () => {
                this.language = id;
                this.drawCode();
              },
            });
            return h('label', { for: input.id }, input, label);
          }),
        ),
        button,
      ),
      ...notes.map((n) => h('p', { class: 'side-note' }, n)),
      code !== null && h('pre', { tabindex: 0, 'aria-label': 'The code' }, code),
    );
    if (focused?.startsWith(`language-${key}`)) document.getElementById(focused)?.focus();
  }

  /** The code to copy, and what to know before running it. */
  private code(): { code: string | null; notes: string[] } {
    const { bench, draft, title, codeOrigin, requestId } = this.o;
    const inTab = codeOrigin !== bench.origin;
    const bodyWrong = takesBody(draft.method) && draft.body.trim() !== '' && jsonProblem(draft.body);
    if (bodyWrong) return { code: null, notes: ['Mend the body first: it isn’t JSON yet.'] };
    if (this.language === 'curl') {
      let built = bench.build(draft);
      // Elsewhere is fine from a terminal, only not from this page.
      if (!built.ok && built.problem.kind === 'elsewhere')
        built = build(draft, bench.valueOf, built.problem.origin);
      if (!built.ok) return { code: null, notes: [this.say(built.problem)] };
      const notes: string[] = [];
      if (built.request.headers.some(([, v]) => /^bearer\b/i.test(v)))
        notes.push('Your token isn’t in it. Copy it from Variables and run TOKEN=… first.');
      if (namesIn(wordsOf(draft)).includes('signed_challenge'))
        notes.push('It carries a signed challenge, which logs in as your test account once.');
      if (inTab)
        notes.push(
          `The anchor in this tab can’t be reached from a terminal, so it points at ${codeOrigin}: run npx useprova anchor there first. Ids made here don’t exist there.`,
        );
      return { code: curlFor(built.request, bench.origin, codeOrigin), notes };
    }
    const variables = bench.vars.list();
    const { missing, steps } = planFor(draft, variables);
    if (missing.length > 0) return { code: null, notes: [this.say({ kind: 'missing', names: missing })] };
    const own =
      steps.length > 0 ? ['It makes its own account and ids on the way, so none of yours are in it.'] : [];
    const o = { draft, title, variables, origin: bench.origin };
    if (this.language === 'script') return { code: scriptFor(o, codeOrigin), notes: own };
    const { running } = this.o.scenarios;
    const last = requestId ? bench.history.lastOf(requestId) : undefined;
    const template = requestById(requestId);
    const asSent = running !== null || (template !== undefined && !sameDraft(template, draft));
    return {
      code: testFor({
        ...o,
        scenario: running,
        startLate: running !== null && startsLate(running.id, draft, variables),
        status: asSent && last && last.status > 0 ? last.status : null,
      }),
      notes: [
        ...own,
        ...(asSent && !last ? ['Send it once first, and the test expects the status you got.'] : []),
      ],
    };
  }

  /** A problem in words, with what to do about it. */
  private say(p: Problem): string {
    const { bench } = this.o;
    if (p.kind === 'missing')
      return p.names.length === 1
        ? `{{${p.names[0]}}} is empty.`
        : `${p.names.map((n) => `{{${n}}}`).join(', ')} are empty.`;
    if (p.kind === 'json')
      return `The body isn’t JSON yet. Line ${p.line}, column ${p.column}: ${p.message}.`;
    if (p.kind === 'header') return `${p.name} can’t go out as a header: check its name and its value.`;
    if (p.kind === 'url')
      return `“${p.url}” isn’t a web address. Start with {{anchor}}, or a server from stellar.toml.`;
    return `Not sent. This playground only talks to its own anchor, ${bench.origin}, so your test token goes nowhere else. To call ${p.origin}, copy the request as cURL.`;
  }
}

/** The text with what is still missing marked. */
function markNames(text: string): (Node | string)[] {
  return text
    .split(/(\{\{\w+\}\})/)
    .filter((part) => part !== '')
    .map((part) => (part.startsWith('{{') ? h('span', { class: 'is-missing' }, part) : part));
}
