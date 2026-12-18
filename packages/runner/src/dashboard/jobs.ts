import type { Keypair } from '@stellar/stellar-sdk';
import { originOf } from '../runs/origin.ts';
import type { RunStore } from '../runs/store.ts';
import type { Setup } from '../setup/load.ts';
import { runApp, scenarioIds } from '../suite.ts';
import type { AppUnderTest } from '../types.ts';
import type { Job } from './types.ts';

export interface JobsOptions {
  store: RunStore;
  /** Loads the app afresh for each run, so an edit counts on the next one. */
  load: () => Promise<AppUnderTest>;
  cwd: string;
  timeoutMs?: number;
  /** Reads your settings and scenarios afresh for each run. Without it, runs use Prova's defaults. */
  setup?: () => Promise<Pick<Setup, 'settings' | 'scenarios'>>;
  /** The key each run is signed with, asked for once a run is done. Without it, runs are kept unsigned. */
  key?: () => Promise<Keypair>;
}

/** Why a run couldn't start. The message is for the person who asked for it. */
export class JobError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409,
  ) {
    super(message);
  }
}

/** Runs the app for the dashboard, one run at a time, and keeps each run. */
export class Jobs {
  private job: Job | null = null;
  private starting = false;
  private working: Promise<void> = Promise.resolve();

  constructor(private readonly o: JobsOptions) {}

  /** The run going on, or the last one. */
  current(): Job | null {
    return this.job;
  }

  /** Starts a run of every scenario, or of `only` these, and returns once it has started. */
  async start(only: string[] | null = null): Promise<Job> {
    if (this.job?.state === 'running' || this.starting) throw new JobError('A run is already going', 409);
    this.starting = true;
    try {
      const setup = await this.readSetup();
      const all = scenarioIds(setup.scenarios);
      const unknown = (only ?? []).filter((id) => !all.includes(id));
      if (unknown.length) throw new JobError(`No scenario called ${unknown.join(', ')}`, 400);
      if (only?.length === 0) throw new JobError('Pick at least one scenario', 400);
      const job: Job = {
        state: 'running',
        total: only ? new Set(only).size : all.length,
        finished: [],
        runId: null,
        error: null,
      };
      this.job = job;
      this.working = this.run(job, only, setup);
      return job;
    } finally {
      this.starting = false;
    }
  }

  private async readSetup(): Promise<Pick<Setup, 'settings' | 'scenarios'>> {
    try {
      return (await this.o.setup?.()) ?? { settings: {}, scenarios: [] };
    } catch (e) {
      throw new JobError(e instanceof Error ? e.message : String(e), 400);
    }
  }

  /** Resolves when nothing is running. */
  async settled(): Promise<void> {
    await this.working;
  }

  private async run(
    job: Job,
    only: string[] | null,
    { settings, scenarios }: Pick<Setup, 'settings' | 'scenarios'>,
  ): Promise<void> {
    const { store, load, cwd, timeoutMs } = this.o;
    try {
      const report = await runApp(await load(), {
        env: settings,
        scenarios,
        ...(only ? { only } : {}),
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        onResult: (r) => job.finished.push({ id: r.id, name: r.name, verdict: r.verdict }),
      });
      const origin = originOf(cwd, { source: 'dashboard' });
      const changed = Object.keys(settings).length > 0;
      const key = await this.o.key?.();
      job.runId = (await store.save(report, { ...origin, ...(changed ? { settings } : {}) }, key)).id;
      job.state = 'done';
    } catch (e) {
      job.error = e instanceof Error ? e.message : String(e);
      job.state = 'failed';
    }
  }
}
