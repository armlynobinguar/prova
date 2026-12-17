import type { Check } from '@prova/checks';
import type { Entry } from '../../bench/history.ts';
import { fill, h } from '../dom.ts';
import { statusClass } from '../format.ts';
import { Tabs } from '../tabs.ts';
import { clock } from './side.ts';

const SPECS: Record<string, string> = Object.fromEntries(
  [1, 10, 12, 31, 38].map((n) => [
    `SEP-${n}`,
    `https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-${String(n).padStart(4, '0')}.md`,
  ]),
);
const MARK = new Map<boolean | null, [sign: string, tone: string, word: string]>([
  [true, ['✓', 'is-ok', 'Right']],
  [false, ['✕', 'is-bad', 'Problem']],
  [null, ['•', 'is-note', 'Note']],
]);

/** Each check, with the SEP it comes from. */
export function checkList(checks: readonly Check[]): HTMLElement {
  return h(
    'ul',
    { class: 'checks' },
    ...checks.map((c) => {
      const [sign, tone, word] = MARK.get(c.ok)!;
      const spec = SPECS[c.ref];
      return h(
        'li',
        {},
        h('span', { class: `sign ${tone}`, 'aria-hidden': 'true' }, sign),
        h('span', {}, h('span', { class: 'sr' }, `${word}: `), c.text),
        spec
          ? h('a', { class: 'ref', href: spec, rel: 'noreferrer', target: '_blank' }, c.ref)
          : h('span', { class: 'ref' }, c.ref),
      );
    }),
  );
}

const WORDS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No content',
  400: 'Bad request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not found',
  409: 'Conflict',
  500: 'Server error',
  503: 'Unavailable',
};

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

/** More than this in one text slows the page down. */
const SHOWN = 200_000;

/** The body as text: indented when it is JSON, never as HTML. */
function bodyText(e: Entry): string {
  let text = e.answer;
  try {
    text = JSON.stringify(JSON.parse(e.answer), null, 2);
  } catch {
    // stellar.toml, or a body cut short: shown as it came.
  }
  return text.length > SHOWN ? `${text.slice(0, SHOWN)}\n…` : text;
}

type View = 'body' | 'headers' | 'checks';

/** The answer to a request: how it went, then its body, its headers and what the SEPs make of it. */
export class AnswerView {
  private view: View = 'body';
  private entry: Entry | null = null;
  private readonly head = h('div', { class: 'answer-head', role: 'status' });
  private readonly row = h('div', {
    class: 'tabs tabs-small',
    id: 'answer-tabs',
    'aria-label': 'The response',
  });
  private readonly panel = h('div', {
    id: 'answer-panel',
    class: 'answer-panel',
    role: 'tabpanel',
    tabindex: 0,
  });
  private readonly tabs = new Tabs(this.row, (id) => {
    this.view = id as View;
    this.draw();
  });

  constructor(root: HTMLElement) {
    fill(root, this.head, this.row, this.panel);
  }

  show(entry: Entry | null, sending: boolean): void {
    const changed = entry?.id !== this.entry?.id;
    this.entry = entry;
    this.row.hidden = entry === null;
    this.panel.hidden = entry === null;
    if (sending) return fill(this.head, h('p', { class: 'empty' }, 'Sending…'));
    if (!entry) {
      return fill(
        this.head,
        h(
          'p',
          { class: 'empty' },
          'Press Send. The answer shows here, with its status, time and size, and the rules it was checked against.',
        ),
      );
    }
    const code = entry.status;
    fill(
      this.head,
      code === 0
        ? h('span', { class: 'status-code code-bad' }, 'No answer')
        : h(
            'span',
            { class: `status-code code-${statusClass(code)}` },
            `${code} ${WORDS[code] ?? ''}`.trim(),
          ),
      h('span', {}, `${entry.ms} ms`),
      h('span', {}, size(entry.size)),
      h('span', {}, clock(entry.at)),
    );
    if (changed) this.panel.scrollTop = 0;
    this.draw();
  }

  private draw(): void {
    const e = this.entry;
    if (!e) return;
    const bad = (e.checks ?? []).filter((c) => c.ok === false).length;
    const panel = 'answer-panel';
    this.tabs.set(
      [
        { id: 'body', panel, label: ['Body'] },
        { id: 'headers', panel, label: ['Headers'] },
        {
          id: 'checks',
          panel,
          label: [
            'Checks',
            h(
              'span',
              { class: `count${bad ? ' is-bad' : ''}` },
              bad ? `${bad} broken` : String(e.checks?.length ?? 0),
            ),
          ],
        },
      ],
      this.view,
    );
    this.panel.setAttribute('aria-labelledby', `tab-answer-tabs-${this.view}`);
    fill(this.panel, ...this.inside(e));
  }

  private inside(e: Entry): HTMLElement[] {
    if (this.view === 'headers')
      return e.answerHeaders.length === 0
        ? [h('p', { class: 'empty' }, 'No headers came back.')]
        : [
            h(
              'dl',
              { class: 'facts' },
              ...e.answerHeaders.flatMap(([name, value]) => [h('dt', {}, name), h('dd', {}, value)]),
            ),
          ];
    if (this.view === 'checks') {
      const good = e.scenario && `“${e.scenario.name}” was on. A good app ${e.scenario.expect}.`;
      return [
        e.checks === null
          ? h('p', { class: 'empty' }, 'No SEP has rules for this request, so nothing was checked.')
          : e.checks.length === 0
            ? h('p', { class: 'empty' }, 'Nothing to check on this one.')
            : checkList(e.checks),
        ...(good ? [h('p', { class: 'good-app' }, good)] : []),
      ];
    }
    if (e.status === 0) return [h('p', { class: 'field-error' }, e.error ?? 'The request failed.')];
    if (e.answer === '') return [h('p', { class: 'empty' }, 'The answer has no body.')];
    return [
      h('pre', {}, bodyText(e)),
      ...(e.cut
        ? [h('p', { class: 'empty' }, 'Cut short: only the start of a long answer survives a reload.')]
        : []),
    ];
  }
}
