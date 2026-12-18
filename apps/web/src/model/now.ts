import type { RunSummary, ScenarioOutcome } from '@prova/runner/runs';

/** A scenario's latest verdict, and the run it came from. */
export interface LatestOutcome extends ScenarioOutcome {
  runId: string;
  runNumber: number;
}

/** The SEPs in the order a transfer meets them, with what each is for. */
export const PARTS: readonly { code: string; name: string }[] = [
  { code: 'S1', name: 'Discovery' },
  { code: 'S10', name: 'Auth' },
  { code: 'S12', name: 'KYC' },
  { code: 'S38', name: 'Quotes' },
  { code: 'S31', name: 'Payments' },
];

export const partName = (code: string) => PARTS.find((p) => p.code === code)?.name ?? code;

const rank = (code: string) => {
  const i = PARTS.findIndex((p) => p.code === code);
  return i === -1 ? PARTS.length : i;
};

/** The apps that have runs, the most recently run first. */
export function appsIn(runs: readonly RunSummary[]): string[] {
  return [...new Set(runs.map((r) => r.app))];
}

/**
 * Where an app stands now: the newest verdict for each scenario it has run.
 * Rerunning only the refused ones therefore updates those and keeps the rest.
 * `runs` is newest first, as the server sends them. A run changed after it was
 * signed, or with a signature that isn't valid, doesn't count.
 */
export function standing(runs: readonly RunSummary[], app: string): LatestOutcome[] {
  const latest = new Map<string, LatestOutcome>();
  for (const run of runs) {
    if (run.app !== app || untrusted(run)) continue;
    for (const o of run.outcomes)
      if (!latest.has(o.id)) latest.set(o.id, { ...o, runId: run.id, runNumber: run.number });
  }
  return [...latest.values()].sort((a, b) => rank(a.code) - rank(b.code));
}

/** A run whose signature says it was changed, or can't be checked. An unsigned run is still trusted. */
export const untrusted = (run: RunSummary) =>
  run.seal?.state === 'changed' || run.seal?.state === 'forged' || run.seal?.state === 'malformed';

export interface Mark {
  code: string;
  name: string;
  struck: number;
  total: number;
}

/** One mark per SEP the app has been tested on. */
export function marks(outcomes: readonly LatestOutcome[]): Mark[] {
  const byCode = new Map<string, Mark>();
  for (const o of outcomes) {
    const mark = byCode.get(o.code) ?? { code: o.code, name: partName(o.code), struck: 0, total: 0 };
    mark.total += 1;
    if (o.verdict === 'struck') mark.struck += 1;
    byCode.set(o.code, mark);
  }
  return [...byCode.values()];
}
