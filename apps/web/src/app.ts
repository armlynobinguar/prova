import { fill, h } from '@prova/playground/dom';
import type {
  DashboardStatus,
  ReceiverCheck,
  RunList,
  ScenarioCatalog,
  Settings,
  SettingsView,
} from '@prova/runner/dashboard';
import type { StoredRun } from '@prova/runner/runs';
import { Refusal, type Data } from './data.ts';
import type { Filter } from './model/list.ts';
import { previousRun } from './model/compare.ts';
import { blankDraft, draftFrom, parseDraft, withStep } from './model/draft.ts';
import { appsIn, standing } from './model/now.ts';
import { hrefOf, parseRoute, type Route } from './route.ts';
import { renderPlace } from './ui/header.ts';
import { callbacksPage } from './ui/callbacks-page.ts';
import { comparePage } from './ui/compare-page.ts';
import { editorPage, renderProblems, type EditorState } from './ui/editor-page.ts';
import { runPage, scenarioToShow } from './ui/run-page.ts';
import { runsPage } from './ui/runs-page.ts';
import { scenariosPage } from './ui/scenarios-page.ts';
import { settingsPage, unsaved } from './ui/settings-page.ts';
import { noSuchRun, unreachable } from './ui/states.ts';
import { tabs } from './ui/tabs.ts';

/** How often to look while a run is going, and while nothing is. */
const BUSY_MS = 250;
const IDLE_MS = 4_000;

/**
 * The dashboard: reads the route and the data, draws one page, and looks
 * again for runs made elsewhere. A run made in a terminal shows up by itself.
 */
export class Dashboard {
  private status: DashboardStatus | null = null;
  private list: RunList | null = null;
  private run: StoredRun | null = null;
  /** The two runs being compared. Runs never change, so they're kept once read. */
  private pair: [StoredRun | null, StoredRun | null] = [null, null];
  private catalog: ScenarioCatalog | null = null;
  private stamping: { id: string; error: string | null } | null = null;
  private settings: SettingsView | null = null;
  /** The settings form as edited, or null when it shows what is saved. */
  private settingsDraft: Settings | null = null;
  private settingsProblems: string[] = [];
  private settingsSaved = false;
  private editor: EditorState = { opened: null, text: '', problems: null, said: null, busy: false };
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  /** Counts checks, so an answer to an older text is dropped. */
  private checks = 0;
  /** Undefined until asked; null where nothing can be checked. */
  private signingKey: string | null | undefined = undefined;
  private receiver = {
    url: 'http://localhost:3000/callbacks',
    check: null as ReceiverCheck | null,
    checking: false,
    error: null as string | null,
  };
  /** Why the last look failed: nothing on the page can be trusted to be current. */
  private problem: string | null = null;
  /** Why a run didn't start. The page itself is fine. */
  private notice: string | null = null;
  private launchedFrom: string | null = null;
  private filter: Filter = 'all';
  private app: string | null = null;
  /** What the last look found. The same again draws nothing, so nobody's place on the page is lost. */
  private drawn = '';
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly data: Data,
    private readonly place: HTMLElement,
    private readonly main: HTMLElement,
  ) {}

  start(): void {
    addEventListener('hashchange', () => void this.look({ moved: true }));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void this.look();
    });
    void this.look();
  }

  private get route(): Route {
    return parseRoute(location.hash);
  }

  /** Reads what the page needs and draws it. */
  private async look(o: { moved?: boolean } = {}): Promise<void> {
    clearTimeout(this.timer);
    const route = this.route;
    try {
      const [status, list] = await Promise.all([this.data.status(), this.data.runs()]);
      // Runs never change once made, so one already open isn't read again.
      const run =
        route.page !== 'run' ? null : this.run?.id === route.id ? this.run : await this.data.run(route.id);
      const pair =
        route.page !== 'compare'
          ? this.pair
          : await Promise.all([this.readRun(route.before), this.readRun(route.after)]);
      const catalog =
        route.page === 'scenarios' || route.page === 'editor' ? await this.data.scenarios() : this.catalog;
      const settings = route.page === 'settings' ? await this.data.settings() : this.settings;
      if (route.page === 'callbacks' && this.signingKey === undefined)
        this.signingKey = await this.data.callbackKey();
      if (hrefOf(route) !== hrefOf(this.route)) return; // Moved on while reading: that look will draw.
      Object.assign(this, { status, list, run, pair, catalog, settings, problem: null });
      if (route.page === 'editor') this.openDraft();
    } catch (e) {
      this.problem = e instanceof Error ? e.message : String(e);
    }
    const { problem, notice, status } = this;
    // A new run elsewhere changes the list, but not the run someone is reading.
    const found = JSON.stringify([hrefOf(route), problem, notice, status, this.watched(route)]);
    if (found !== this.drawn) this.draw();
    this.drawn = found;
    if (o.moved) this.arrive();
    this.followLaunch();
    if (status?.mode === 'sample' && !problem) return;
    const busy = status?.job?.state === 'running';
    // A hidden tab stops looking, and looks once when it is shown again.
    if (busy || !document.hidden) this.timer = setTimeout(() => void this.look(), busy ? BUSY_MS : IDLE_MS);
  }

  /** What else on a page, besides the status, means it should be drawn again. */
  private watched(route: Route): unknown {
    switch (route.page) {
      case 'runs':
        return this.list;
      case 'run':
        return [this.run?.id, this.list?.runs.length, this.stamping];
      case 'compare':
        return [this.pair.map((r) => r?.id), this.list?.runs.length];
      case 'scenarios':
        return [this.catalog, this.list];
      case 'settings':
        return [this.settings, this.settingsProblems, this.settingsSaved];
      case 'editor':
        return [this.editor.opened, this.editor.said, this.editor.busy, this.yours().map((s) => s.id)];
      case 'callbacks':
        return [this.signingKey, this.receiver.check, this.receiver.checking, this.receiver.error];
      default:
        return null;
    }
  }

  private async stampRun(id: string): Promise<void> {
    this.stamping = { id, error: null };
    this.draw();
    try {
      this.run = await this.data.stampRun(id);
      this.list = await this.data.runs();
      this.stamping = null;
    } catch (e) {
      this.stamping = { id, error: e instanceof Error ? e.message : String(e) };
    }
    this.draw();
  }

  private async readRun(id: string): Promise<StoredRun | null> {
    return [this.run, ...this.pair].find((r) => r?.id === id) ?? (await this.data.run(id));
  }

  private editSetting(key: string, value: string): void {
    const view = this.settings;
    if (!view) return;
    const draft = { ...(this.settingsDraft ?? view.values), [key]: value };
    this.settingsDraft = draft;
    this.settingsSaved = false;
    // Only the buttons change: drawing the form again would move the caret out of the field.
    const changed = unsaved(draft, view.values, view.specs);
    const save = this.main.querySelector<HTMLButtonElement>('#save-settings');
    const reset = this.main.querySelector<HTMLButtonElement>('#reset-settings');
    if (save) save.disabled = !changed;
    if (reset) reset.disabled = !changed && Object.keys(view.values).length === 0;
    const said = save?.parentElement?.querySelector('[aria-live]');
    if (said) said.textContent = changed ? 'Not saved yet.' : '';
  }

  private async saveSettings(values: Settings): Promise<void> {
    try {
      this.settings = await this.data.saveSettings(values);
      Object.assign(this, { settingsDraft: null, settingsProblems: [], settingsSaved: true });
    } catch (e) {
      this.settingsProblems =
        e instanceof Refusal && e.problems.length ? e.problems : [e instanceof Error ? e.message : String(e)];
      this.settingsSaved = false;
    }
    this.draw();
    if (this.settingsProblems.length) document.getElementById('settings-problems')?.focus();
  }

  private yours() {
    return this.catalog?.scenarios.filter((s) => s.custom) ?? [];
  }

  /** Starts the draft a route asks for, once: coming back to the same route keeps what was typed. */
  private openDraft(): void {
    const route = this.route;
    const catalog = this.catalog;
    if (route.page !== 'editor' || !catalog || this.editor.opened === hrefOf(route)) return;
    const taken = catalog.scenarios.map((s) => s.id);
    const from = route.from ? catalog.scenarios.find((s) => s.id === route.from) : undefined;
    this.editor = {
      opened: hrefOf(route),
      text: from ? draftFrom(from, taken) : blankDraft(taken),
      problems: null,
      said: route.from && !from ? `There is no scenario called ${route.from}: this is a new one.` : null,
      busy: false,
    };
    void this.checkDraft();
  }

  private editDraft(text: string): void {
    this.editor.text = text;
    this.editor.problems = null;
    this.editor.said = null;
    this.showDraftCheck();
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => void this.checkDraft(), 350);
  }

  private async checkDraft(): Promise<void> {
    const n = ++this.checks;
    const parsed = parseDraft(this.editor.text);
    const problems = parsed.ok
      ? await this.data.checkScenario(parsed.value).catch((e: unknown) => [String(e)])
      : [parsed.error];
    if (n !== this.checks) return;
    this.editor.problems = problems;
    this.showDraftCheck();
  }

  /** The check and the buttons, in place: drawing the page again would move the caret. */
  private showDraftCheck(): void {
    const { problems, busy } = this.editor;
    const el = this.main.querySelector('#draft-problems');
    if (el) renderProblems(el, problems);
    const holds = problems !== null && problems.length === 0;
    const save = this.main.querySelector<HTMLButtonElement>('#save-scenario');
    const run = this.main.querySelector<HTMLButtonElement>('#save-run-scenario');
    if (save) save.disabled = busy || !holds;
    if (run) run.disabled = busy || !holds || this.status?.job?.state === 'running';
  }

  /** The id in the text when it names one of yours that is saved. */
  private savedId(): string | null {
    const parsed = parseDraft(this.editor.text);
    const id = parsed.ok ? parsed.value.id : null;
    return typeof id === 'string' && this.yours().some((s) => s.id === id) ? id : null;
  }

  private async saveDraft(run: boolean): Promise<void> {
    const parsed = parseDraft(this.editor.text);
    if (!parsed.ok || typeof parsed.value.id !== 'string') return;
    const id = parsed.value.id;
    this.editor.busy = true;
    this.draw();
    try {
      await this.data.saveScenario({ ...parsed.value, id });
      this.catalog = await this.data.scenarios();
      this.editor.said = `Saved as ${id}. Every run includes it from now on.`;
      // The draft now belongs to its own route, so coming back opens it as saved.
      this.editor.opened = hrefOf({ page: 'editor', from: id });
      this.editor.busy = false;
      history.replaceState(null, '', this.editor.opened);
      if (run) await this.launch([id]);
    } catch (e) {
      this.editor.problems =
        e instanceof Refusal && e.problems.length ? e.problems : [e instanceof Error ? e.message : String(e)];
      this.editor.busy = false;
    }
    this.draw();
  }

  private async removeDraft(id: string): Promise<void> {
    this.editor.busy = true;
    try {
      await this.data.deleteScenario(id);
      this.catalog = await this.data.scenarios();
      this.editor.opened = null;
      location.hash = hrefOf({ page: 'scenarios' });
    } catch (e) {
      this.editor.said = `Not deleted: ${e instanceof Error ? e.message : String(e)}`;
    }
    this.editor.busy = false;
    this.draw();
  }

  private async checkReceiver(): Promise<void> {
    const r = this.receiver;
    Object.assign(r, { checking: true, error: null });
    this.draw();
    try {
      r.check = await this.data.checkReceiver(r.url);
    } catch (e) {
      r.error = e instanceof Error ? e.message : String(e);
    }
    r.checking = false;
    this.draw();
    document.getElementById(r.error ? 'receiver-url' : 'probes-h')?.focus();
  }

  private async launch(only: string[] | null): Promise<void> {
    this.notice = null;
    try {
      await this.data.start(only);
      this.launchedFrom = location.hash;
    } catch (e) {
      this.notice = e instanceof Error ? e.message : String(e);
    }
    await this.look();
  }

  /** Opens the run just made, for someone still on the older run they started it from. */
  private followLaunch(): void {
    const job = this.status?.job;
    if (this.launchedFrom === null || !job || job.state === 'running') return;
    // From a run, or from a scenario run on its own: the new run is what they want to see.
    const page = this.route.page;
    const stayed =
      location.hash === this.launchedFrom && (page === 'run' || page === 'scenarios' || page === 'editor');
    this.launchedFrom = null;
    if (stayed && job.runId) location.hash = hrefOf({ page: 'run', id: job.runId, scenario: null });
  }

  private draw(): void {
    const { status, list, run, route } = this;
    // Put the keyboard back where it was: drawing replaces the element that had it.
    const focused = document.activeElement?.id;
    const now = Date.now();
    const apps = list ? appsIn(list.runs) : [];
    const app = this.app !== null && apps.includes(this.app) ? this.app : (apps[0] ?? null);
    const [before, after] = this.pair;
    const title =
      run && route.page === 'run'
        ? `Run ${run.number}`
        : route.page === 'compare' && before && after
          ? `Run ${before.number} → ${after.number}`
          : (({ scenarios: 'Scenarios' } as Record<string, string>)[route.page] ?? 'Runs');
    document.title = `${title} · Prova`;
    renderPlace(this.place, status);
    const page = () => {
      if (this.problem || !status || !list)
        return unreachable(this.problem ?? 'no answer', () => void this.look());
      if (route.page === 'runs')
        return runsPage(
          { status, list, app, filter: this.filter, now },
          {
            run: (only) => void this.launch(only),
            filter: (filter) => {
              this.filter = filter;
              this.draw();
            },
            app: (name) => {
              this.app = name;
              this.draw();
            },
          },
        );
      if (route.page === 'scenarios')
        return this.catalog
          ? scenariosPage(
              { status, catalog: this.catalog, app, latest: app ? standing(list.runs, app) : [] },
              (only) => void this.launch(only),
            )
          : null;
      if (route.page === 'settings') {
        const view = this.settings;
        if (!view) return null;
        return settingsPage(
          {
            status,
            view,
            draft: this.settingsDraft ?? view.values,
            problems: this.settingsProblems,
            saved: this.settingsSaved,
          },
          {
            edit: (key, value) => this.editSetting(key, value),
            save: () => void this.saveSettings(this.settingsDraft ?? view.values),
            reset: () => void this.saveSettings({}),
          },
        );
      }
      if (route.page === 'editor')
        return this.editor.opened === null
          ? null
          : editorPage(
              { status, state: this.editor, yours: this.yours(), savedId: this.savedId() },
              {
                input: (text) => this.editDraft(text),
                addStep: (step) => {
                  const text = withStep(this.editor.text, step);
                  if (text === null) {
                    this.editor.said = 'Fix the JSON first, then add a step.';
                  } else {
                    this.editor.text = text;
                    this.editor.said = null;
                    this.editor.problems = null;
                    void this.checkDraft();
                  }
                  this.draw();
                },
                save: (run) => void this.saveDraft(run),
                remove: (id) => void this.removeDraft(id),
              },
            );
      if (route.page === 'callbacks')
        return this.signingKey === undefined
          ? null
          : callbacksPage(
              { signingKey: this.signingKey, ...this.receiver },
              { url: (url) => (this.receiver.url = url), check: () => void this.checkReceiver() },
            );
      if (route.page === 'compare') {
        const [before, after] = this.pair;
        if (!before || !after) return noSuchRun();
        return comparePage({ before, after, runs: list.runs });
      }
      if (route.page !== 'run') return null;
      if (!run) return noSuchRun();
      const summary = list.runs.find((r) => r.id === run.id);
      return runPage(
        {
          status,
          run,
          scenario: route.scenario,
          report: this.data.report(run.id),
          now,
          previous: summary ? previousRun(list.runs, summary) : null,
          summary: summary ?? null,
          stamp: status.canStamp
            ? {
                go: () => void this.stampRun(run.id),
                busy: this.stamping?.id === run.id && this.stamping.error === null,
                error: this.stamping?.id === run.id ? this.stamping.error : null,
              }
            : null,
        },
        (only) => void this.launch(only),
      );
    };
    fill(
      this.main,
      tabs(route.page),
      this.notice && h('p', { class: 'alert', role: 'alert' }, `The run didn’t start: ${this.notice}`),
      page(),
    );
    if (focused && focused !== 'main') document.getElementById(focused)?.focus();
    // On a phone the scenarios are a strip: bring the open one into it, without moving the page.
    const strip = this.main.querySelector('.scenarios ul');
    const open = strip?.querySelector<HTMLElement>('[aria-current]');
    if (strip && open) strip.scrollLeft = open.offsetLeft - strip.clientWidth / 4;
  }

  /** After following a link: start at the top, with a screen reader on the heading. */
  private arrive(): void {
    const heading = this.main.querySelector('h1');
    const shown = this.run && this.route.page === 'run' && scenarioToShow(this.run, this.route.scenario);
    heading?.focus({ preventScroll: Boolean(shown) });
    if (!shown) scrollTo(0, 0);
  }
}
