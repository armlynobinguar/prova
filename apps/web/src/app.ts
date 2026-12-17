import { fill, h } from '@prova/playground/dom';
import type { DashboardStatus, RunList } from '@prova/runner/dashboard';
import type { StoredRun } from '@prova/runner/runs';
import type { Data } from './data.ts';
import type { Filter } from './model/list.ts';
import { appsIn } from './model/now.ts';
import { hrefOf, parseRoute, type Route } from './route.ts';
import { renderPlace } from './ui/header.ts';
import { runPage, scenarioToShow } from './ui/run-page.ts';
import { runsPage } from './ui/runs-page.ts';
import { noSuchRun, unreachable } from './ui/states.ts';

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
      if (hrefOf(route) !== hrefOf(this.route)) return; // Moved on while reading: that look will draw.
      Object.assign(this, { status, list, run, problem: null });
    } catch (e) {
      this.problem = e instanceof Error ? e.message : String(e);
    }
    const { problem, notice, status, list, run } = this;
    // A new run elsewhere changes the list, but not the run someone is reading.
    const found = JSON.stringify([
      hrefOf(route),
      problem,
      notice,
      status,
      route.page === 'runs' ? list : run?.id,
    ]);
    if (found !== this.drawn) this.draw();
    this.drawn = found;
    if (o.moved) this.arrive();
    this.followLaunch();
    if (status?.mode === 'sample' && !problem) return;
    const busy = status?.job?.state === 'running';
    // A hidden tab stops looking, and looks once when it is shown again.
    if (busy || !document.hidden) this.timer = setTimeout(() => void this.look(), busy ? BUSY_MS : IDLE_MS);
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
    const stayed = location.hash === this.launchedFrom && this.route.page === 'run';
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
    const title = run && route.page === 'run' ? `Run ${run.number}` : 'Runs';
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
      if (!run) return noSuchRun();
      return runPage(
        { status, run, scenario: route.scenario, report: this.data.report(run.id), now },
        (only) => void this.launch(only),
      );
    };
    fill(
      this.main,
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
