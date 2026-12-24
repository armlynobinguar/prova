import { describe, expect, it } from 'vitest';
import { PROBES } from '../src/probe/probes/index.ts';
import { runProbes } from '../src/probe/run.ts';
import { mockAnchor, verdicts } from './probe-anchor.ts';

describe('every probe against Prova’s own anchor', () => {
  it('strikes them all, with nothing left unchecked', async () => {
    const { options } = mockAnchor();
    const report = await runProbes(PROBES, options);
    expect(report.probe.unchecked.map((u) => [u.id, u.reason])).toEqual([]);
    expect(report.results.filter((r) => r.verdict === 'refused').map((r) => [r.id, r.reason])).toEqual([]);
    expect(report.struck).toBe(PROBES.length);
  });

  it('has unique ids and codes', () => {
    expect(new Set(PROBES.map((p) => p.id)).size).toBe(PROBES.length);
    expect(new Set(PROBES.map((p) => p.code)).size).toBe(PROBES.length);
  });

  it('cites a request for every SEP verdict', async () => {
    const { options } = mockAnchor();
    const report = await runProbes(PROBES, options);
    for (const r of report.results.filter((r) => r.group !== 'Callbacks'))
      expect(r.evidence.calls.length, r.id).toBeGreaterThan(0);
    expect(verdicts(report)['callbacks.signed']).toBe('struck');
  });
});
