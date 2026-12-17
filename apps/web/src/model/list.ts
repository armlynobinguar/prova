import type { RunCommit, RunSource, RunSummary } from '@prova/runner/runs';
import { partName } from './now.ts';

export type Filter = 'all' | 'refused' | 'ci';

export const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'refused', label: 'Refused' },
  { id: 'ci', label: 'From CI' },
];

export function filterRuns(runs: readonly RunSummary[], filter: Filter): RunSummary[] {
  if (filter === 'refused') return runs.filter((r) => r.refused > 0);
  if (filter === 'ci') return runs.filter((r) => r.source === 'ci');
  return [...runs];
}

/** What a run covered: "14 scenarios", "Auth · 4 scenarios", or the one scenario's name. */
export function coverage(run: RunSummary): string {
  const [first] = run.outcomes;
  if (!first) return 'No scenarios';
  if (run.outcomes.length === 1) return first.name;
  const count = `${run.outcomes.length} scenarios`;
  return run.outcomes.every((o) => o.code === first.code) ? `${partName(first.code)} · ${count}` : count;
}

const SOURCES: Record<RunSource, string> = {
  cli: 'Terminal',
  ci: 'CI',
  dashboard: 'Dashboard',
  sample: 'Sample',
};

/** "CI · main". */
export function sourceLabel(run: Pick<RunSummary, 'source' | 'commit'>): string {
  const source = SOURCES[run.source] ?? run.source;
  return run.commit?.branch ? `${source} · ${run.commit.branch}` : source;
}

/** "1a2b3c4", with a + when files had changes that weren't committed. */
export function commitLabel(commit: RunCommit | null): string {
  return commit ? `${commit.sha.slice(0, 7)}${commit.dirty ? '+' : ''}` : '—';
}
