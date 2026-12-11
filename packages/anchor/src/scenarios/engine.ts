import type { Sep31Status } from '../sep31/transaction.ts';
import { apply, restore, snapshot } from './levers.ts';
import { describeTrigger, fires, type Happening } from './triggers.ts';
import type { Levers, Scenario, StepRecord } from './types.ts';

export interface ActiveScenario {
  scenario: Scenario;
  startedAt: number;
  /** Names of the steps that have fired so far. */
  fired: string[];
}

interface Run {
  scenario: Scenario;
  startedAt: number;
  baseline: Levers;
  done: Set<number>;
  seen: Map<number, { count: number }>;
}

/**
 * Runs one scenario at a time against the anchor's live rules. Starting one
 * saves the rules as they are; each step changes them when its trigger fires;
 * stopping puts them back. Every step that fires is logged with what it changed,
 * which is the evidence the runner's checks cite.
 */
export class ScenarioEngine {
  private run: Run | null = null;
  private records: StepRecord[] = [];

  constructor(
    private readonly levers: Levers,
    private readonly now: () => number,
    private readonly catalog: readonly Scenario[],
  ) {}

  list(): readonly Scenario[] {
    return this.catalog;
  }

  find(id: string): Scenario | undefined {
    return this.catalog.find((s) => s.id === id);
  }

  get active(): ActiveScenario | null {
    if (!this.run) return null;
    const { scenario, startedAt, done } = this.run;
    return { scenario, startedAt, fired: scenario.steps.filter((_, i) => done.has(i)).map((s) => s.name) };
  }

  /** Starts a scenario, stopping any other first. Throws for an unknown id. */
  start(id: string): ActiveScenario {
    const scenario = this.find(id);
    if (!scenario) throw new Error(`No scenario called ${id}`);
    this.stop();
    this.run = {
      scenario,
      startedAt: this.now(),
      baseline: snapshot(this.levers),
      done: new Set(),
      seen: new Map(),
    };
    this.happen({ kind: 'start' });
    return this.active!;
  }

  /** Puts the rules back as they were before the scenario. Does nothing when none is running. */
  stop(): void {
    if (!this.run) return;
    restore(this.levers, this.run.baseline);
    this.run = null;
  }

  /** A request is about to be answered. Steps it fires apply to this very request. */
  onRequest(method: string, path: string): void {
    this.happen({ kind: 'request', method, path });
  }

  /** A SEP-31 transaction reached `status`. */
  onStatus(status: Sep31Status): void {
    this.happen({ kind: 'status', status });
  }

  /** Fires timer steps whose time has come. The server calls it every second; tests call it after moving the clock. */
  tick(): void {
    if (this.run) this.happen({ kind: 'tick', elapsedMs: this.now() - this.run.startedAt });
  }

  /** Steps that fired, oldest first, across runs until cleared. */
  log(): readonly StepRecord[] {
    return this.records;
  }

  clearLog(): void {
    this.records = [];
  }

  private happen(h: Happening): void {
    const run = this.run;
    if (!run) return;
    run.scenario.steps.forEach((step, i) => {
      if (run.done.has(i)) return;
      let seen = run.seen.get(i);
      if (!seen) run.seen.set(i, (seen = { count: 0 }));
      if (!fires(step.when, h, seen)) return;
      run.done.add(i);
      const at = this.now();
      const did = step.do.flatMap((a) => apply(this.levers, a, at));
      this.records.push({
        scenario: run.scenario.id,
        step: step.name,
        at,
        trigger: describeTrigger(step.when),
        did,
      });
    });
  }
}
