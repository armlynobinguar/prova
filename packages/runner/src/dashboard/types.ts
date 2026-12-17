import type { RunSummary } from '../runs/types.ts';
import type { Verdict } from '../types.ts';

/** A run the dashboard started, as it goes. */
export interface Job {
  state: 'running' | 'done' | 'failed';
  /** How many scenarios it will run. */
  total: number;
  finished: { id: string; name: string; verdict: Verdict }[];
  /** The stored run, once it is done. */
  runId: string | null;
  /** Why it failed, when the app couldn't be loaded or run. */
  error: string | null;
}

/** `data/status.json`: what this dashboard can do, and what it is doing. */
export interface DashboardStatus {
  /** `live` runs on your machine over your runs. `sample` is the static copy on useprova.dev. */
  mode: 'live' | 'sample';
  /** The app it can run, or null when it was started without one. */
  app: { name: string; command: string } | null;
  job: Job | null;
}

/** `data/runs.json`. */
export interface RunList {
  /** Newest first. */
  runs: RunSummary[];
  /** Files in the folder that aren't runs this version can read. */
  unreadable: number;
}
