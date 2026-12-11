import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { defaultFaultRules, inOutage } from '../src/faults/rules.ts';
import { testConfig } from './helpers.ts';

const config = testConfig();
const T0 = Date.parse('2026-12-11T00:00:00Z');

describe('inOutage', () => {
  const outage = { paths: ['/sep31'], status: 503, until: T0 + 30_000 };

  it('covers the listed paths until the end time', () => {
    expect(inOutage(outage, '/sep31/transactions', T0)).toBe(true);
    expect(inOutage(outage, '/sep31', T0 + 29_999)).toBe(true);
    expect(inOutage(outage, '/sep31/transactions', T0 + 30_000)).toBe(false);
  });

  it('matches whole path segments only', () => {
    expect(inOutage(outage, '/sep310', T0)).toBe(false);
    expect(inOutage(outage, '/sep12/customer', T0)).toBe(false);
  });

  it('covers every SEP route when no path is listed, but never Prova’s own', () => {
    const all = { ...outage, paths: [] };
    expect(inOutage(all, '/auth', T0)).toBe(true);
    expect(inOutage(all, '/_prova/calls', T0)).toBe(false);
    expect(inOutage(all, '/health', T0)).toBe(false);
  });
});

describe('fault middleware', () => {
  it('fails covered requests with the status and a Retry-After, then recovers', async () => {
    let clock = T0;
    const faults = defaultFaultRules({ outage: { paths: [], status: 503, until: T0 + 30_000 } });
    const app = createApp({ config, faults, now: () => clock });
    const down = await app.request('/.well-known/stellar.toml');
    expect(down.status).toBe(503);
    expect(down.headers.get('retry-after')).toBe('30');
    expect(((await down.json()) as { error: string }).error).toContain('down for now');

    clock = T0 + 30_000;
    expect((await app.request('/.well-known/stellar.toml')).status).toBe(200);
  });

  it('keeps failed calls on the record', async () => {
    const calls = new MemoryCallStore();
    const faults = defaultFaultRules({ outage: { paths: ['/sep31'], status: 500, until: T0 + 1000 } });
    const app = createApp({ config, faults, calls, now: () => T0 });
    await app.request('/sep31/info');
    expect(calls.list({ limit: 1 })[0]).toMatchObject({ path: '/sep31/info', status: 500 });
  });

  it('waits out the latency before SEP routes only', async () => {
    const waited: number[] = [];
    const faults = defaultFaultRules({ latencyMs: 250 });
    const app = createApp({ config, faults, sleep: async (ms) => void waited.push(ms) });
    await app.request('/.well-known/stellar.toml');
    await app.request('/_prova/calls');
    expect(waited).toEqual([250]);
  });

  it('reads the rules on every request', async () => {
    const faults = defaultFaultRules();
    const app = createApp({ config, faults, now: () => T0 });
    expect((await app.request('/sep31/info')).status).not.toBe(503);
    faults.outage = { paths: ['/sep31'], status: 503, until: T0 + 5000 };
    expect((await app.request('/sep31/info')).status).toBe(503);
  });
});
