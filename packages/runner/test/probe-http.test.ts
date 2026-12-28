import { describe, expect, it } from 'vitest';
import { cite, errorOf, ProbeHttp } from '../src/probe/http.ts';

const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.pathname === '/down') throw new Error('connect ECONNREFUSED');
  const sent = init?.body ? JSON.parse(String(init.body)) : null;
  if (u.pathname === '/token')
    return Response.json({ token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJHQSJ9.c2lnbmF0dXJl' });
  return Response.json(
    { error: 'amount is required', echo: sent, auth: new Headers(init?.headers).get('authorization') },
    { status: 400 },
  );
}) as typeof fetch;

describe('ProbeHttp', () => {
  it('records each call with its timing, as the anchor records calls', async () => {
    const http = new ProbeHttp(fetcher, () => 1000);
    const reply = await http.send('SEP-31', 'POST', 'https://a.example/sep31/transactions', {
      json: { asset_code: 'USDC' },
      token: 'tok',
      query: { x: '1', skipped: undefined },
    });
    expect(reply.status).toBe(400);
    expect(errorOf(reply)).toBe('amount is required');
    expect((reply.body as { auth: string }).auth).toBe('Bearer tok');
    expect(reply.record).toMatchObject({
      at: 1000,
      method: 'POST',
      path: '/sep31/transactions',
      query: '?x=1',
      sep: 'SEP-31',
      status: 400,
      requestBody: '{"asset_code":"USDC"}',
    });
    expect(cite(reply)).toMatch(
      /^POST https:\/\/a\.example\/sep31\/transactions\?x=1 → 400 in \d+ ms: “amount is required”$/,
    );
  });

  it('keeps no token signature in the evidence', async () => {
    const http = new ProbeHttp(fetcher, () => 0);
    const reply = await http.send('SEP-10', 'POST', 'https://a.example/token');
    expect((reply.body as { token: string }).token).toMatch(/c2lnbmF0dXJl$/);
    expect(reply.record.responseBody).not.toContain('c2lnbmF0dXJl');
  });

  it('says when no answer came instead of throwing', async () => {
    const http = new ProbeHttp(fetcher, () => 0);
    const reply = await http.send('SEP-1', 'GET', 'https://a.example/down');
    expect(reply.status).toBe(0);
    expect(cite(reply)).toContain('no answer (connect ECONNREFUSED)');
  });

  it('hands each probe only its own calls', async () => {
    const http = new ProbeHttp(fetcher, () => 0);
    await http.send('SEP-1', 'GET', 'https://a.example/one');
    expect(http.take()).toHaveLength(1);
    await http.send('SEP-1', 'GET', 'https://a.example/two');
    await http.send('SEP-1', 'GET', 'https://a.example/three');
    expect(http.take().map((c) => c.path)).toEqual(['/two', '/three']);
    expect(http.calls).toHaveLength(3);
  });
});
