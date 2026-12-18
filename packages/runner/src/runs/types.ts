import type { Settings } from '../setup/settings.ts';
import type { ReportSignature } from '../sign/signature.ts';
import type { ReportStamp } from '../stamp/stamp.ts';
import type { RunReport, Verdict } from '../types.ts';

/** Where a run was started from. */
export type RunSource = 'cli' | 'ci' | 'dashboard' | 'sample';

/** The commit the app was at, when it ran inside a git repository. */
export interface RunCommit {
  sha: string;
  branch: string | null;
  /** True when files had changes that weren't committed, so the commit alone doesn't say what ran. */
  dirty: boolean;
}

/** What is known about a run besides its report. */
export interface RunOrigin {
  source: RunSource;
  commit: RunCommit | null;
  /** The anchor settings the run used, when any differed from the defaults. */
  settings?: Settings;
}

/** A run as it is kept on disk. */
export interface StoredRun extends RunOrigin {
  /** Bumped when this shape changes. The report inside has its own version. */
  version: 1;
  /** Sorts by time, and names the file. */
  id: string;
  /** Counts up from 1 in one folder of runs: "Run 12". */
  number: number;
  report: RunReport;
  /** Over everything above, so no verdict, commit or setting can be changed unseen. Missing on older runs. */
  signature?: ReportSignature;
  /** Where the signature's digest was put on testnet, added after signing. */
  stamp?: ReportStamp;
}

/** What a run's signature says, as lists show it. */
export interface RunSeal {
  /** `signed`: it checks out. `unsigned`: made before runs were signed, or with --no-sign.
   * `changed`: edited after signing. `forged` and `malformed`: a signature that can't be trusted. */
  state: 'signed' | 'unsigned' | 'changed' | 'forged' | 'malformed';
  signer: string | null;
  message: string;
  /** The testnet transaction it says it was stamped in. Checked by `prova verify`, not here. */
  stamp?: { txHash: string; ledger: number; explorer: string };
}

/** One scenario of a run, without its evidence. */
export interface ScenarioOutcome {
  id: string;
  code: string;
  name: string;
  verdict: Verdict;
  reason: string;
}

/** A run as lists show it: the verdicts and no evidence. */
export interface RunSummary extends RunOrigin {
  id: string;
  number: number;
  app: string;
  startedAt: string;
  durationMs: number;
  struck: number;
  refused: number;
  outcomes: ScenarioOutcome[];
  /** Whether the run is as it was signed. Missing where nothing checked it. */
  seal?: RunSeal;
}

export function summarize(run: StoredRun): RunSummary {
  const { id, number, source, commit, report } = run;
  return {
    id,
    number,
    source,
    commit,
    app: report.app,
    startedAt: report.startedAt,
    durationMs: report.durationMs,
    struck: report.struck,
    refused: report.refused,
    outcomes: report.results.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      verdict: r.verdict,
      reason: r.reason,
    })),
  };
}
