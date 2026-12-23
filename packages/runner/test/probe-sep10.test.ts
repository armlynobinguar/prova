import { describe, expect, it } from 'vitest';
import { SEP1_PROBES } from '../src/probe/probes/sep1.ts';
import { SEP10_PROBES } from '../src/probe/probes/sep10.ts';
import { runProbes } from '../src/probe/run.ts';
import type { ProbeReport } from '../src/probe/types.ts';
import { mockAnchor, type MockOptions } from './probe-anchor.ts';

const PROBES = [...SEP1_PROBES, ...SEP10_PROBES];

export const verdicts = (r: ProbeReport) =>
  Object.fromEntries([
    ...r.results.map((x) => [x.id, x.verdict]),
    ...r.probe.unchecked.map((x) => [x.id, 'unchecked']),
  ]);

const probe = (o: MockOptions = {}, extra = {}) => {
  const { options } = mockAnchor(o);
  return runProbes(PROBES, { ...options, ...extra });
};

describe('SEP-10 probes', () => {
  it('strike every SEP-10 probe on Prova’s own anchor', async () => {
    const report = await probe();
    const sep10 = report.results.filter((r) => r.group === 'SEP-10');
    expect(report.probe.unchecked).toEqual([]);
    expect(sep10.map((r) => [r.id, r.verdict])).toEqual(SEP10_PROBES.map((p) => [p.id, 'struck']));
  });

  it('cite the wait they sat through for an expired challenge', async () => {
    const report = await probe();
    const expired = report.results.find((r) => r.id === 'sep10.expired')!;
    expect(expired.evidence.warps[0]!.why).toMatch(/maxTime/);
    expect(expired.virtualMs).toBeGreaterThan(15 * 60 * 1000 - 5000);
    expect(expired.cited.at(-1)).toMatch(/POST .*\/auth → 400/);
  });

  it('leave an expiry they would wait too long for unchecked', async () => {
    const report = await probe({}, { maxWaitMs: 30_000 });
    const left = report.probe.unchecked.find((u) => u.id === 'sep10.expired')!;
    expect(left.reason).toMatch(/pass --wait 9\d\d/);
  });

  it('catch challenges signed by a key that isn’t SIGNING_KEY', async () => {
    const v = verdicts(await probe({ auth: { wrongSigningKey: true } }));
    expect(v['sep10.signing-key']).toBe('refused');
    expect(v['sep10.token']).toBe('refused');
    expect(v['sep10.replay']).toBe('unchecked');
  });

  it('catch an anchor that takes an expired challenge', async () => {
    const v = verdicts(await probe({ frozen: true }));
    expect(v['sep10.expired']).toBe('refused');
    expect(v['sep10.replay']).toBe('struck');
  });

  it('catch an anchor that takes altered tokens', async () => {
    const report = await probe({ anyToken: true });
    expect(verdicts(report)['sep10.altered-token']).toBe('refused');
    const altered = report.results.find((r) => r.id === 'sep10.altered-token')!;
    expect(altered.reason).toMatch(/another account and with alg none/);
  });

  it('refuse to sign a challenge for another network', async () => {
    const report = await probe({ auth: { challengeNetwork: 'Test SDF Future Network ; October 2022' } });
    const v = verdicts(report);
    // The response still names Testnet, so the challenge is read as Testnet: its signature doesn't match.
    expect(v['sep10.signing-key']).toBe('refused');
  });
});
