import { describe, expect, it } from 'vitest';
import { refused, struck, unchecked } from '../src/probe/finding.ts';
import { picked, runProbes } from '../src/probe/run.ts';
import { isProbeReport, type Probe } from '../src/probe/types.ts';

const fetcher = (async () => Response.json({ ok: true })) as typeof fetch;

function probe(id: string, run: Probe['run'], extra: Partial<Probe> = {}): Probe {
  return {
    id,
    code: id.toUpperCase(),
    group: 'SEP-10',
    name: id,
    does: 'sends',
    expect: 'answers',
    run,
    ...extra,
  };
}

describe('runProbes', () => {
  it('gives each probe a verdict with its own calls, and keeps what it couldn’t check apart', async () => {
    const report = await runProbes(
      [
        probe('a', async (ctx) => {
          await ctx.http.send('SEP-10', 'GET', 'https://a.example/auth');
          return struck('fine', ['line']);
        }),
        probe('b', async () => refused('wrong')),
        probe('c', async () => unchecked('no token')),
      ],
      { target: 'a.example', fetch: fetcher },
    );
    expect(isProbeReport(report)).toBe(true);
    expect(report.app).toBe('a.example on Testnet');
    expect([report.struck, report.refused]).toEqual([1, 1]);
    expect(report.results.map((r) => r.id)).toEqual(['a', 'b']);
    expect(report.results[0]!.evidence.calls).toHaveLength(1);
    expect(report.results[1]!.evidence.calls).toHaveLength(0);
    expect(report.probe.unchecked).toMatchObject([{ id: 'c', reason: 'no token' }]);
  });

  it('stops when a probe says so, and says why for every probe after it', async () => {
    const report = await runProbes(
      [
        probe('a', async () => ({ ...refused('mainnet'), stop: true })),
        probe('b', async () => struck('never')),
      ],
      { target: 'a.example', fetch: fetcher },
    );
    expect(report.probe.stopped).toBe('mainnet');
    expect(report.probe.unchecked[0]!.reason).toMatch(/stopped before this probe: mainnet/);
  });

  it('turns a probe that throws into one it couldn’t check', async () => {
    const report = await runProbes([probe('a', async () => Promise.reject(new Error('boom')))], {
      target: 'a.example',
      fetch: fetcher,
    });
    expect(report.probe.unchecked[0]!.reason).toContain('boom');
  });

  it('records the waits it sat through', async () => {
    let clock = 0;
    const report = await runProbes(
      [
        probe('a', async (ctx) => {
          await ctx.wait(5000, 'until it expires');
          return struck('ok');
        }),
      ],
      { target: 'a.example', fetch: fetcher, now: () => clock, sleep: async (ms) => void (clock += ms) },
    );
    expect(report.results[0]!.evidence.warps).toEqual([{ at: 0, seconds: 5, why: 'until it expires' }]);
    expect(report.results[0]!.virtualMs).toBe(5000);
  });

  it('runs only what --only picks, and what those need', async () => {
    const ran: string[] = [];
    const mk = (id: string, feeds = false) =>
      probe(id, async () => (ran.push(id), struck('ok')), feeds ? { feeds } : {});
    await runProbes([mk('sep10.token', true), mk('sep10.replay'), mk('sep38.quote')], {
      target: 'a.example',
      fetch: fetcher,
      only: ['sep38'],
    });
    expect(ran).toEqual(['sep10.token', 'sep38.quote']);
  });
});

describe('picked', () => {
  const p = probe('sep10.expired', async () => struck(''), { code: 'A10' });
  it('matches an id, a prefix or a code', () => {
    expect(picked(p, [])).toBe(true);
    expect(picked(p, ['sep10'])).toBe(true);
    expect(picked(p, ['A10'])).toBe(true);
    expect(picked(p, ['sep10.expired'])).toBe(true);
    expect(picked(p, ['sep1'])).toBe(false);
  });
});
