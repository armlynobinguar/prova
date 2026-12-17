import { originOf } from '../runs/origin.ts';
import type { RunStore } from '../runs/store.ts';
import { runApp, scenarioIds } from '../suite.ts';
import type { AppUnderTest } from '../types.ts';
import type { Job } from './types.ts';

export interface JobsOptions {
  store: RunStore;
  /** Loads the app afresh for each run, so an edit counts on the next one. */
  load: () => Promise<AppUnderTest>;
  cwd: string;
  timeoutMs?: number;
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
  private working: Promise<void> = Promise.resolve();

  constructor(private readonly o: JobsOptions) {}

  /** The run going on, or the last one. */
  current(): Job | null {
    return this.job;
  }

  /** Starts a run of every scenario, or of `only` these, and returns at once. */
  start(only: string[] | null = null): Job {
    if (this.job?.state === 'running') throw new JobError('A run is already going', 409);
    const all = scenarioIds();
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
    this.working = this.run(job, only);
    return job;
  }

  /** Resolves when nothing is running. */
  async settled(): Promise<void> {
    await this.working;
  }

  private async run(job: Job, only: string[] | null): Promise<void> {
    const { store, load, cwd, timeoutMs } = this.o;
    try {
      const report = await runApp(await load(), {
        ...(only ? { only } : {}),
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        onResult: (r) => job.finished.push({ id: r.id, name: r.name, verdict: r.verdict }),
      });
      job.runId = (await store.save(report, originOf(cwd, { source: 'dashboard' }))).id;
      job.state = 'done';
    } catch (e) {
      job.error = e instanceof Error ? e.message : String(e);
      job.state = 'failed';
    }
  }
}
