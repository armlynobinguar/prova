import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { sepForPath } from '../src/calls/sep.ts';
import { MemoryCallStore, type CallRecord } from '../src/calls/store.ts';
import { testConfig } from './helpers.ts';

function call(n: number, sep = 'SEP-10'): CallRecord {
  return {
    id: String(n),
    at: n,
    method: 'GET',
    path: '/auth',
    query: '',
    sep,
    status: 200,
    durationMs: 1,
    account: null,
    requestBody: null,
  };
}

describe('MemoryCallStore', () => {
  it('lists newest first and honours the limit', () => {
    const store = new MemoryCallStore();
    [1, 2, 3].forEach((n) => store.record(call(n)));
    expect(store.list({ limit: 2 }).map((c) => c.id)).toEqual(['3', '2']);
  });

  it('drops the oldest calls past its capacity', () => {
    const store = new MemoryCallStore(2);
    [1, 2, 3].forEach((n) => store.record(call(n)));
    expect(store.list().map((c) => c.id)).toEqual(['3', '2']);
  });

  it('filters by SEP', () => {
    const store = new MemoryCallStore();
    store.record(call(1, 'SEP-1'));
    store.record(call(2, 'SEP-10'));
    expect(store.list({ sep: 'SEP-1' }).map((c) => c.id)).toEqual(['1']);
  });
});

describe('sepForPath', () => {
  it.each([
    ['/.well-known/stellar.toml', 'SEP-1'],
    ['/auth', 'SEP-10'],
    ['/sep12/customer', 'SEP-12'],
    ['/sep38/quote', 'SEP-38'],
    ['/sep31/transactions', 'SEP-31'],
    ['/sep24/transactions/deposit/interactive', 'SEP-24'],
    ['/sep6/deposit', 'SEP-6'],
    ['/sep60', 'other'],
    ['/elsewhere', 'other'],
  ])('%s -> %s', (path, sep) => expect(sepForPath(path)).toBe(sep));
});

describe('call recording', () => {
  it('records answered calls, including 404s, with status and body', async () => {
    const calls = new MemoryCallStore();
    const app = createApp({ config: testConfig(), calls });
    await app.request('/auth', {
      method: 'POST',
      body: '{"transaction":"x"}',
      headers: { 'content-type': 'application/json' },
    });
    const [recorded] = calls.list();
    expect(recorded).toMatchObject({
      method: 'POST',
      path: '/auth',
      sep: 'SEP-10',
      requestBody: '{"transaction":"x"}',
    });
    expect(recorded?.status).toBeGreaterThanOrEqual(400);
  });

  it('keeps what the anchor answered, and the app still gets it', async () => {
    const calls = new MemoryCallStore();
    const app = createApp({ config: testConfig(), calls });
    const res = await app.request('/sep38/info');
    const body = await res.text();
    expect(body).toContain('assets');
    expect(calls.list()[0]?.responseBody).toBe(body);
  });

  it('does not record health checks or its own inspection API', async () => {
    const calls = new MemoryCallStore();
    const app = createApp({ config: testConfig(), calls });
    await app.request('/health');
    await app.request('/_prova/calls');
    expect(calls.list()).toHaveLength(0);
  });

  it('serves recorded calls on /_prova/calls and clears them', async () => {
    const app = createApp({ config: testConfig() });
    await app.request('/nowhere');
    const body = (await (await app.request('/_prova/calls')).json()) as { calls: CallRecord[] };
    expect(body.calls[0]).toMatchObject({ path: '/nowhere', status: 404, sep: 'other' });
    expect((await app.request('/_prova/calls', { method: 'DELETE' })).status).toBe(204);
    const after = (await (await app.request('/_prova/calls')).json()) as { calls: CallRecord[] };
    expect(after.calls).toHaveLength(0);
  });
});
