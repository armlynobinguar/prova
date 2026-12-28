import { transferScenarios } from '@prova/anchor';
import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { journeyFor } from '../src/demo/transfers.ts';
import { runApp } from '../src/suite.ts';

const ids = transferScenarios().map((s) => s.id);
const transfersOnly = { only: ids };

describe('the demo app on the transfer scenarios', () => {
  it('is refused exactly twice: it doesn’t restart an expired URL or answer an info update', async () => {
    const report = await runApp(demoApp(), transfersOnly);
    expect(report.results.map((r) => r.id)).toEqual(ids);
    const refusedIds = report.results.filter((r) => r.verdict === 'refused').map((r) => r.id);
    expect(
      refusedIds,
      JSON.stringify(report.results.filter((r) => r.verdict === 'refused').map((r) => [r.id, r.reason])),
    ).toEqual(['sep24.url-expires', 'sep6.kyc-mid-flow']);
    expect(report.struck).toBe(12);
  });

  it('is struck everywhere with those flaws off', async () => {
    const report = await runApp(demoApp({ restartExpiredUrl: true, answerInfoUpdates: true }), transfersOnly);
    expect(report.results.filter((r) => r.verdict === 'refused').map((r) => [r.id, r.reason])).toEqual([]);
    expect(report.struck).toBe(14);
  });

  it('runs after the core 14 with transfers: true, and leaves the core results as they were', async () => {
    const report = await runApp(demoApp(), { transfers: true });
    expect(report.results).toHaveLength(28);
    expect(report.results.filter((r) => r.verdict === 'refused').map((r) => r.id)).toEqual([
      'sep10.jwt-expires',
      'sep31.duplicate-callback',
      'sep24.url-expires',
      'sep6.kyc-mid-flow',
    ]);
  });

  it('explains each refusal with the calls behind it', async () => {
    const report = await runApp(demoApp(), { only: ['sep24.url-expires', 'sep6.kyc-mid-flow'] });
    const [url, mid] = report.results;
    expect(url!.reason).toBe('The interactive URL had expired and the app didn’t ask for a new one');
    expect(url!.cited.some((l) => /GET \/sep24\/interactive\?token=.* → 403/.test(l))).toBe(true);
    expect(url!.cited.some((l) => /Prova paused 10 s/.test(l))).toBe(true);
    expect(mid!.reason).toBe(
      'Left the transfer in pending_customer_info_update: send birth_date, address through SEP-12',
    );
  });

  it('picks the journey from the scenario', () => {
    expect(journeyFor('sep24.withdraw-stuck')).toEqual({ sep: 'SEP-24', kind: 'withdraw' });
    expect(journeyFor('sep24.popup-abandoned')).toEqual({ sep: 'SEP-24', kind: 'deposit' });
    expect(journeyFor('sep6.amount-limits')).toEqual({ sep: 'SEP-6', kind: 'withdraw' });
    expect(journeyFor('sep6.needs-kyc')).toEqual({ sep: 'SEP-6', kind: 'deposit' });
    expect(journeyFor('sep31.refund')).toBeNull();
  });
});
