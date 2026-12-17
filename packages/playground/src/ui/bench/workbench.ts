import { draftFrom, type Bench } from '../../bench/bench.ts';
import { draftOf, requestById, sameDraft, type Draft } from '../../bench/collection.ts';
import type { Entry } from '../../bench/history.ts';
import type { Scenarios, ScenarioState } from '../../bench/scenarios.ts';
import { fill, h } from '../dom.ts';
import { Tabs } from '../tabs.ts';
import { AnswerView } from './answer.ts';
import { Editor } from './editor.ts';
import { clock, CollectionTree, renderHistory, renderScenarios, VariablesView } from './side.ts';

const GUIDE = 'guide';
const TERMINAL = 'terminal';
type Side = 'requests' | 'scenarios' | 'history' | 'variables';
/** What a phone shows: one of the three at a time. */
type Area = 'side' | 'work' | 'answer';

interface OpenTab {
  key: string;
  requestId: string | null;
  title: string;
  method: string;
  draft: Draft;
  /** The answer on show. */
  entryId: string | null;
  sending: boolean;
  editor: Editor;
}

const $ = (id: string) => document.getElementById(id)!;

/** Copies text and says so on the button for a moment. */
export async function copyText(button: HTMLButtonElement, text: string): Promise<void> {
  const label = button.dataset.label ?? button.textContent ?? '';
  button.dataset.label = label;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => (button.textContent = label), 1500);
}

/** The panes around the guided run: what there is to send, the requests open, and their answers. */
export class Workbench {
  private open: OpenTab[] = [];
  private active = GUIDE;
  private side: Side = 'requests';
  private area: Area = 'work';
  private readonly tabs = new Tabs($('tabs'), (id, moved) => {
    this.show(id);
    if (id === TERMINAL) this.openTerminal(!moved);
  });
  private readonly sideTabs = new Tabs($('side-tabs'), (id) => this.showSide(id as Side));
  private readonly areaTabs = new Tabs($('areas'), (id) => this.showArea(id as Area));
  private readonly answer = new AnswerView($('answer'));
  private readonly tree: CollectionTree;
  private readonly variables: VariablesView;
  /** What the two long lists were last drawn from: the same again is left alone, with the keyboard in it. */
  private drawnHistory: readonly Entry[] | null = null;
  private drawnScenarios: ScenarioState | null = null;

  constructor(
    private readonly bench: Bench,
    private readonly scenarios: Scenarios,
    private readonly codeOrigin: string,
    private readonly openTerminal: (focus: boolean) => void,
  ) {
    this.tree = new CollectionTree($('requests'), bench, (id) => this.openRequest(id));
    this.variables = new VariablesView($('variables'), bench, (id) => this.openRequest(id), copyText);
    bench.onChange(() => this.update());
    scenarios.onChange(() => this.update());
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      const tab = this.current;
      if (!tab) return;
      e.preventDefault();
      // A variable being typed counts, though its field still has the keyboard.
      document.activeElement?.dispatchEvent(new Event('change', { bubbles: true }));
      void this.send(tab);
    });
    this.update();
  }

  private get current(): OpenTab | undefined {
    return this.open.find((t) => t.key === this.active);
  }

  /** Shows the guided run, where Run all steps can be followed. */
  showGuide(): void {
    this.show(GUIDE);
  }

  /** Opens one of the collection's requests, or a variable to type in as "var:name". */
  openRequest(id: string): void {
    if (id.startsWith('var:')) {
      this.showSide('variables');
      this.showArea('side');
      return $(`var-${id.slice(4)}`).focus();
    }
    const template = requestById(id);
    if (!template) return;
    if (!this.open.some((t) => t.key === id)) {
      const draft = draftOf(this.bench.history.draft(id) ?? template);
      this.add(id, id, template.title, draft, this.bench.history.lastOf(id)?.id ?? null);
    }
    this.show(id);
  }

  /** Opens a request from the history as it was sent, to change and send again. */
  private openEntry(e: Entry): void {
    const key = `sent-${e.id}`;
    if (!this.open.some((t) => t.key === key))
      this.add(key, e.requestId, `${e.title}, ${clock(e.at)}`, draftFrom(e), e.id);
    this.show(key);
  }

  private add(
    key: string,
    requestId: string | null,
    title: string,
    draft: Draft,
    entryId: string | null,
  ): void {
    const { bench, scenarios, codeOrigin } = this;
    const tab: OpenTab = {
      key,
      requestId,
      title,
      method: draft.method,
      draft,
      entryId,
      sending: false,
      editor: new Editor({
        key,
        title,
        requestId,
        draft,
        codeOrigin,
        bench,
        scenarios,
        send: () => void this.send(tab),
        edited: () => {
          tab.method = draft.method;
          // Only the collection's own requests keep their edits: one from the history is a copy.
          const template = key === requestId ? requestById(requestId) : undefined;
          if (template) bench.history.keepDraft(requestId!, sameDraft(template, draft) ? null : draft);
          this.drawTabs();
          this.tree.update(this.active);
        },
        open: (id) => this.openRequest(id),
        fillIn: (names) => void this.fillIn(tab, names),
        copy: (button, text) => void copyText(button, text),
      }),
    };
    this.open.push(tab);
  }

  private close(key: string): void {
    const i = this.open.findIndex((t) => t.key === key);
    this.open.splice(i, 1);
    if (this.active === key) this.show(this.open[i]?.key ?? this.open[i - 1]?.key ?? GUIDE);
    else this.update();
    this.tabs.focus(this.active);
  }

  private async send(tab: OpenTab): Promise<void> {
    if (tab.sending) return;
    tab.sending = true;
    tab.editor.sending(true);
    this.drawAnswer();
    const sent = await this.bench.send(tab.draft, tab.requestId, tab.title);
    tab.sending = false;
    tab.editor.sending(false);
    if ('kind' in sent) tab.editor.stopped(sent);
    else {
      tab.editor.stopped(null);
      tab.entryId = sent.id;
      // What fired may have changed what the anchor does next.
      if (this.scenarios.running) void this.scenarios.refresh();
      if (this.active === tab.key) this.showArea('answer');
    }
    this.update();
  }

  /** Sends what fills the missing names, then leaves you at the request you were on. */
  private async fillIn(tab: OpenTab, names: string[]): Promise<void> {
    tab.sending = true;
    tab.editor.sending(true);
    const failed = await this.bench.fillIn(names);
    tab.sending = false;
    tab.editor.sending(false);
    // One that failed is the thing to look at.
    if (failed) this.openRequest(failed.requestId!);
    this.update();
  }

  private show(key: string): void {
    this.active = key;
    this.showArea('work');
    this.update();
    this.tabs.reveal(key);
  }

  showSide(side: Side): void {
    this.side = side;
    this.update();
  }

  showArea(area: Area): void {
    this.area = area;
    $('bench').dataset.area = area;
    this.drawAreas();
  }

  private drawAreas(): void {
    this.areaTabs.set(
      [
        { id: 'side', panel: 'side', label: ['Browse'] },
        {
          id: 'work',
          panel: 'work',
          label: [{ [GUIDE]: 'Guided run', [TERMINAL]: 'Terminal' }[this.active] ?? 'Request'],
        },
        { id: 'answer', panel: 'answer', label: ['Response'] },
      ],
      this.area,
    );
  }

  private drawTabs(): void {
    this.tabs.set(
      [
        { id: GUIDE, panel: 'guide', label: ['Guided run'] },
        { id: TERMINAL, panel: 'terminal', label: ['Terminal'] },
        ...this.open.map((t) => ({
          id: t.key,
          panel: 'editor',
          label: [h('span', { class: 'method' }, t.method), h('span', { class: 'tab-title' }, t.title)],
          close: () => this.close(t.key),
          closeLabel: `Close ${t.title}`,
        })),
      ],
      this.active,
    );
  }

  private drawAnswer(): void {
    const tab = this.current;
    const entry = this.bench.history.find(tab?.entryId ?? null) ?? null;
    $('bench').dataset.answer = entry ? 'some' : 'none';
    this.answer.show(entry, tab?.sending ?? false);
  }

  private drawSide(): void {
    const { history } = this.bench;
    const item = (id: Side, label: string, n = 0) => ({
      id,
      panel: id,
      label: [label, ...(n > 0 ? [h('span', { class: 'count' }, String(n))] : [])],
    });
    this.sideTabs.set(
      [
        item('requests', 'Requests'),
        item('scenarios', 'Scenarios'),
        item('history', 'History', history.entries.length),
        item('variables', 'Variables'),
      ],
      this.side,
    );
    for (const id of ['requests', 'scenarios', 'history', 'variables']) $(id).hidden = id !== this.side;
    this.tree.update(this.active);
    this.variables.update();
    if (history.entries !== this.drawnHistory) {
      this.drawnHistory = history.entries;
      renderHistory($('history'), history.entries, {
        open: (e) => this.openEntry(e),
        clear: () => {
          history.clear();
          this.update();
        },
      });
    }
    if (this.scenarios.state === this.drawnScenarios) return;
    this.drawnScenarios = this.scenarios.state;
    renderScenarios($('scenarios'), this.scenarios, {
      choose: (id) => void this.scenarios.choose(id),
      open: (id) => this.openRequest(id),
    });
  }

  private update(): void {
    // The collection's own tabs always show the newest answer, the guided run's included.
    for (const t of this.open)
      if (t.key === t.requestId) t.entryId = this.bench.history.lastOf(t.key)?.id ?? null;
    const tab = this.current;
    $('guide').hidden = this.active !== GUIDE;
    $('terminal').hidden = this.active !== TERMINAL;
    $('editor').hidden = !tab;
    // Neither of the two has one answer of its own to show under it.
    $('bench').dataset.guide = String(!tab);
    if (tab) {
      const editor = $('editor');
      if (editor.firstChild !== tab.editor.el) fill(editor, tab.editor.el);
      tab.editor.update();
      editor.setAttribute('aria-labelledby', `tab-tabs-${tab.key}`);
    }
    this.drawTabs();
    this.drawAreas();
    this.drawSide();
    this.drawAnswer();
  }
}
