import { describe, expect, it } from 'vitest';
import { createAnchor } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { isSepPath } from '../src/cors.ts';
import { testConfig } from './helpers.ts';

const ORIGIN = { origin: 'http://localhost:3000' };

function anchor() {
  const calls = new MemoryCallStore();
  return { calls, ...createAnchor({ config: testConfig(), calls }) };
}

describe('CORS', () => {
  it.each(['/.well-known/stellar.toml', '/auth', '/sep12/customer', '/sep38/info', '/sep31/info'])(
    'lets any origin read %s, refusals included',
    async (path) => {
      const res = await anchor().app.request(path, { headers: ORIGIN });
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
    },
  );

  it('answers the preflight a JSON call with a token triggers, and keeps it out of the log', async () => {
    const { app, calls } = anchor();
    const res = await app.request('/sep31/transactions', {
      method: 'OPTIONS',
      headers: {
        ...ORIGIN,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toBe('authorization,content-type');
    expect(res.headers.get('access-control-allow-methods')).toContain('PUT');
    expect(calls.list()).toHaveLength(0);
  });

  it('lets a page read Retry-After during an outage', async () => {
    const { app, scenarios } = anchor();
    scenarios.start('sep31.anchor-5xx');
    const res = await app.request('/sep31/transactions', { method: 'POST', headers: ORIGIN });
    expect(res.status).toBe(503);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-expose-headers')).toBe('Retry-After');
  });

  it.each(['/_prova/calls', '/_prova/scenarios', '/health'])('keeps %s to its own origin', async (path) => {
    const res = await anchor().app.request(path, { headers: ORIGIN });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('matches whole path segments only', () => {
    expect(isSepPath('/auth')).toBe(true);
    expect(isSepPath('/authors')).toBe(false);
  });
});
