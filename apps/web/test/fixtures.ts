import type { RunSummary } from '@prova/runner/runs';

const CODES: Record<string, string> = { sep1: 'S1', sep10: 'S10', sep12: 'S12', sep38: 'S38', sep31: 'S31' };

/** A run summary from `{ 'sep1.toml': true }`: true is struck, false refused. */
export function summary(
  number: number,
  verdicts: Record<string, boolean>,
  over: Partial<RunSummary> = {},
): RunSummary {
  const outcomes = Object.entries(verdicts).map(([id, ok]) => ({
    id,
    code: CODES[id.split('.')[0]!] ?? 'X',
    name: id,
    verdict: ok ? ('struck' as const) : ('refused' as const),
    reason: ok ? 'Did it' : 'Did not',
  }));
  return {
    id: `run-${number}`,
    number,
    source: 'cli',
    commit: null,
    app: 'Acme',
    startedAt: '2026-12-17T06:00:00.000Z',
    durationMs: 400,
    struck: outcomes.filter((o) => o.verdict === 'struck').length,
    refused: outcomes.filter((o) => o.verdict === 'refused').length,
    outcomes,
    ...over,
  };
}
