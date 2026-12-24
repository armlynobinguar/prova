import { describe, expect, it } from 'vitest';
import { PROBES } from '../src/probe/probes/index.ts';
import { runProbes, type ProbeOptions } from '../src/probe/run.ts';
import { mockAnchor, verdicts, type MockOptions } from './probe-anchor.ts';

async function probe(o: MockOptions = {}, extra: Partial<ProbeOptions> = {}) {
  const { options } = mockAnchor(o);
  const report = await runProbes(PROBES, { ...options, ...extra });
  return { report, v: verdicts(report), find: (id: string) => report.results.find((r) => r.id === id) };
}

describe('probes against a deliberately non-compliant anchor', () => {
  it('catch a quote honoured after its expires_at', async () => {
    const { v, find } = await probe({ frozen: true });
    expect(v['sep38.honoured']).toBe('struck');
    expect(v['sep38.expired']).toBe('refused');
    expect(find('sep38.expired')!.reason).toMatch(/still opened a transaction/);
    expect(find('sep38.expired')!.evidence.warps[0]!.why).toMatch(/expires_at/);
  });

  it('catch unsigned callbacks', async () => {
    const { v, find } = await probe({ unsignedCallbacks: true });
    expect(v['callbacks.accepted']).toBe('struck');
    expect(v['callbacks.signed']).toBe('refused');
    expect(find('callbacks.signed')!.reason).toMatch(/unsigned/);
    expect(v['callbacks.fresh']).toBe('unchecked');
  });

  it('catch stale callbacks', async () => {
    // A frozen clock signs every callback with the time the anchor started, long before it arrives.
    const { v, find } = await probe({ frozen: true });
    expect(v['callbacks.signed']).toBe('struck');
    expect(v['callbacks.fresh']).toBe('refused');
    expect(find('callbacks.fresh')!.reason).toMatch(/s old/);
  });

  it('catch callbacks signed by a key that isn’t SIGNING_KEY', async () => {
    const { v, find } = await probe({ forgedCallbacks: true });
    expect(v['callbacks.signed']).toBe('refused');
    expect(find('callbacks.signed')!.reason).toMatch(/doesn’t check out/);
    expect(v['callbacks.fresh']).toBe('struck');
  });

  it('catch validation errors that open transactions instead', async () => {
    const opened = () =>
      Response.json({ id: 'anything', stellar_account_id: 'G', stellar_memo: '1' }, { status: 201 });
    const { v, find } = await probe({ override: { '/sep31/transactions': opened } });
    for (const id of [
      'sep31.no-token',
      'sep31.no-amount',
      'sep31.unknown-asset',
      'sep31.over-limit',
      'sep31.customer-info',
    ])
      expect(v[id], id).toBe('refused');
    expect(find('sep31.no-amount')!.reason).toMatch(/was accepted/);
  });

  it('leave a transaction unchecked while SEP-12 is still deciding', async () => {
    const { v, report } = await probe({ env: { PROVA_KYC_PROCESSING_SECONDS: '3600' } });
    expect(v['sep12.sender']).toBe('struck');
    expect(report.results.find((r) => r.id === 'sep12.sender')!.reason).toMatch(/PROCESSING/);
    expect(v['sep31.open']).toBe('unchecked');
    expect(report.probe.unchecked.find((u) => u.id === 'sep31.open')!.reason).toMatch(
      /accept the sender, and it is PROCESSING/,
    );
    expect(v['callbacks.accepted']).toBe('unchecked');
  });

  it('say what they can’t check without a reachable callback receiver', async () => {
    const { report } = await probe({}, { inbox: null });
    const left = report.probe.unchecked.find((u) => u.id === 'callbacks.accepted')!;
    expect(left.reason).toMatch(/--callback-url/);
  });

  it('leave a quote expiry they would wait too long for unchecked, and say how to check it', async () => {
    const { report } = await probe({}, { maxWaitMs: 20_000 });
    const left = report.probe.unchecked.find((u) => u.id === 'sep38.expired')!;
    expect(left.reason).toMatch(/pass --wait 3\d\d/);
  });

  it('catch a guarded endpoint that lets anyone in', async () => {
    const open = () => Response.json({ status: 'NEEDS_INFO', fields: {} });
    const { v } = await probe({ override: { '/sep12/customer': open } });
    expect(v['sep12.no-token']).toBe('refused');
    expect(v['sep10.altered-token']).toBe('refused');
    expect(v['sep12.fields']).toBe('refused');
  });
});
