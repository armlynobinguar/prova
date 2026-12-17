import type { Shell, Tone } from '../shell/shell.ts';
import { Unfinished } from '../shell/words.ts';
import { fill, h } from './dom.ts';

/** Lines kept on the screen, and the most one answer may take. */
const MAX_LINES = 1000;
const MAX_TEXT = 60_000;
/** Commands ↑ brings back. Kept in memory only, as a line can have a token in it. */
const MAX_TYPED = 100;

const TRY = ['run', 'ls', 'send transfer --fill', 'scenario rejected', 'help'];

/** The terminal's screen: what was written, and the line being typed. */
export class Terminal {
  private readonly shell: Shell;
  private typed: string[] = [];
  /** Where ↑ has got to in what was typed, and the line it left. */
  private at = 0;
  private draft = '';
  private readonly log = h('div', {
    class: 'term-log',
    role: 'log',
    tabindex: 0,
    'aria-label': 'Terminal output',
  });
  private readonly line = h('textarea', {
    id: 'term-line',
    rows: 1,
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    'aria-label': 'Command',
    'aria-describedby': 'term-hint',
    onkeydown: (e) => this.onKey(e as KeyboardEvent),
    oninput: () => this.fit(),
  });
  private readonly stop = h(
    'button',
    { type: 'button', class: 'btn', onclick: () => this.shell.stop() },
    'Stop',
  );
  private readonly enter = h(
    'button',
    { type: 'button', class: 'btn', onclick: () => void this.submit() },
    'Enter',
  );

  constructor(root: HTMLElement, start: (print: Terminal['print'], clear: () => void) => Shell) {
    this.shell = start(this.print, this.clear);
    fill(
      root,
      this.log,
      h(
        'div',
        { class: 'term-try' },
        h('span', {}, 'Try'),
        ...TRY.map((text) =>
          h('button', { type: 'button', class: 'link', onclick: () => void this.play(text) }, text),
        ),
      ),
      h(
        'div',
        { class: 'term-in' },
        h('span', { 'aria-hidden': 'true' }, '$'),
        this.line,
        this.stop,
        this.enter,
      ),
      h(
        'p',
        { id: 'term-hint', class: 'term-hint' },
        'Reaches this page’s anchor and nothing else. Paste a curl, or type help. Tab completes, ↑ brings back.',
      ),
    );
    this.draw();
    this.print(
      'A small shell for this page’s anchor: the same requests, variables and scenarios, by name.\nrun plays a whole transfer. help lists the rest.',
      'dim',
    );
  }

  focus(): void {
    // On a phone this would bring up the keyboard before anything could be read.
    if (matchMedia('(pointer: fine)').matches) this.line.focus();
  }

  readonly print = (text: string, tone: Tone | 'typed' = ''): void => {
    const cut =
      text.length > MAX_TEXT
        ? `${text.slice(0, MAX_TEXT)}\n… (cut here: it is ${text.length} characters)`
        : text;
    const below = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight;
    this.log.append(h('pre', { class: tone && `term-${tone}` }, cut));
    while (this.log.childElementCount > MAX_LINES) this.log.firstChild!.remove();
    // Someone who scrolled up to read is left there.
    if (below < 40 || tone === 'typed') this.log.scrollTop = this.log.scrollHeight;
  };

  readonly clear = (): void => fill(this.log);

  private draw(): void {
    this.stop.hidden = !this.shell.busy;
    this.enter.hidden = !this.stop.hidden;
  }

  private fit(): void {
    this.line.rows = Math.min(8, this.line.value.split('\n').length);
  }

  private put(text: string): void {
    this.line.value = text;
    this.line.setSelectionRange(text.length, text.length);
    this.fit();
  }

  private play(text: string): Promise<void> {
    if (this.shell.busy) return Promise.resolve();
    this.put(text);
    return this.submit();
  }

  private async submit(): Promise<void> {
    const { shell } = this;
    const text = this.line.value;
    if (shell.busy || text.trim() === '') return;
    let going: Promise<boolean>;
    try {
      going = shell.run(text);
    } catch (e) {
      // More to come: the line grows, as a shell's > prompt does.
      if (e instanceof Unfinished) return this.put(`${text}\n`);
      this.print(text, 'typed');
      return this.print(e instanceof Error ? e.message : String(e), 'bad');
    }
    if (this.typed.at(-1) !== text) this.typed = [...this.typed, text].slice(-MAX_TYPED);
    this.at = this.typed.length;
    this.put('');
    this.print(text, 'typed');
    this.draw();
    await going;
    this.draw();
  }

  private recall(step: number): void {
    const to = Math.min(this.typed.length, Math.max(0, this.at + step));
    if (to === this.at) return;
    if (this.at === this.typed.length) this.draft = this.line.value;
    this.at = to;
    this.put(this.typed[to] ?? this.draft);
  }

  private onKey(e: KeyboardEvent): void {
    const { line, shell } = this;
    if (e.isComposing) return;
    const { value, selectionStart: from, selectionEnd: to } = line;
    const key = e.ctrlKey && !e.altKey ? `^${e.key.toLowerCase()}` : e.key;
    const act = {
      Enter: () => void this.submit(),
      ArrowUp: () => this.recall(-1),
      ArrowDown: () => this.recall(1),
      Tab: () => this.complete(value, from),
      '^l': this.clear,
      '^c': () => (shell.busy ? shell.stop() : this.put('')),
    }[key];
    if (!act) return;
    // Shift+Enter starts a new line, and ↑ ↓ move within one that has several.
    if (e.shiftKey && key !== '^c') return;
    if (key === 'ArrowUp' && value.slice(0, from).includes('\n')) return;
    if (key === 'ArrowDown' && value.slice(to).includes('\n')) return;
    // Ctrl+C on a selection copies, wherever on the page it is.
    if (key === '^c' && (from !== to || String(getSelection()) !== '')) return;
    // With nothing typed, Tab moves on, so the keyboard is never stuck here.
    if (key === 'Tab' && value.trim() === '') return;
    e.preventDefault();
    act();
  }

  private complete(value: string, caret: number): void {
    const { word, options } = this.shell.complete(value.slice(0, caret));
    if (options.length === 0) return;
    // As far as they all agree.
    let shared = options[0]!;
    while (!options.every((o) => o.startsWith(shared))) shared = shared.slice(0, -1);
    if (shared === word) return this.print(options.join('  '), 'dim');
    const text =
      shared + (options.length === 1 && !/[$={]$/.test(value.slice(0, caret - word.length)) ? ' ' : '');
    const start = caret - word.length;
    line(this.line, value.slice(0, start) + text + value.slice(caret), start + text.length);
  }
}

function line(el: HTMLTextAreaElement, value: string, caret: number): void {
  el.value = value;
  el.setSelectionRange(caret, caret);
}
