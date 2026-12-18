import type { ScenarioResult, Verdict } from '@prova/runner';
import type { RunSummary, StoredRun } from '@prova/runner/runs';

/** What happened to one scenario between two runs. */
export type Change = 'fixed' | 'broke' | 'still-refused' | 'still-struck' | 'only-before' | 'only-after';

export interface Side {
  verdict: Verdict;
  reason: string;
  /** Requests the app made to the anchor. */
  calls: number;
}

export interface ScenarioDiff {
  id: string;
  code: string;
  name: string;
  change: Change;
  before: Side | null;
  after: Side | null;
}

export interface Comparison {
  rows: ScenarioDiff[];
  fixed: number;
  broke: number;
  /** Settings that differ between the runs, defaults as blank. */
  settings: { key: string; before: string | null; after: string | null }[];
  /** False when the runs are of different apps: still comparable, worth saying. */
  sameApp: boolean;
}

const side = (r: ScenarioResult): Side => ({
  verdict: r.verdict,
  reason: r.reason,
  calls: r.evidence.calls.length,
});

function changeOf(before: Side | null, after: Side | null): Change {
  if (!before) return 'only-after';
  if (!after) return 'only-before';
  if (before.verdict === after.verdict) return after.verdict === 'struck' ? 'still-struck' : 'still-refused';
  return after.verdict === 'struck' ? 'fixed' : 'broke';
}

/** Scenario by scenario, what changed from `before` to `after`, in the order the later run has them. */
export function compareRuns(before: StoredRun, after: StoredRun): Comparison {
  const was = new Map(before.report.results.map((r) => [r.id, r]));
  const now = new Map(after.report.results.map((r) => [r.id, r]));
  const ids = [...now.keys(), ...[...was.keys()].filter((id) => !now.has(id))];
  const rows = ids.map((id): ScenarioDiff => {
    const b = was.get(id);
    const a = now.get(id);
    const any = (a ?? b)!;
    const diff = { before: b ? side(b) : null, after: a ? side(a) : null };
    return { id, code: any.code, name: any.name, change: changeOf(diff.before, diff.after), ...diff };
  });
  const s1 = before.settings ?? {};
  const s2 = after.settings ?? {};
  const keys = [...new Set([...Object.keys(s1), ...Object.keys(s2)])].sort();
  return {
    rows,
    fixed: rows.filter((r) => r.change === 'fixed').length,
    broke: rows.filter((r) => r.change === 'broke').length,
    settings: keys
      .filter((k) => s1[k] !== s2[k])
      .map((key) => ({ key, before: s1[key] ?? null, after: s2[key] ?? null })),
    sameApp: before.report.app === after.report.app,
  };
}

/** "1 fixed, nothing broke", for the headline. */
export function changeLine(c: Comparison): string {
  if (c.fixed === 0 && c.broke === 0) return 'No verdict changed';
  const parts = [c.fixed > 0 && `${c.fixed} fixed`, c.broke > 0 && `${c.broke} broke`].filter(Boolean);
  return c.broke === 0 ? `${parts.join('')}, nothing broke` : parts.join(', ');
}

/**
 * The run to compare `run` with by default: the newest earlier run of the same
 * app that has a scenario in common with it. `runs` is newest first.
 */
export function previousRun(runs: readonly RunSummary[], run: RunSummary): RunSummary | null {
  const ids = new Set(run.outcomes.map((o) => o.id));
  return (
    runs.find((r) => r.app === run.app && r.number < run.number && r.outcomes.some((o) => ids.has(o.id))) ??
    null
  );
}
