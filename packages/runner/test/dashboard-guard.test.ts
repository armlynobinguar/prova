import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { localOnly } from '../src/dashboard/guard.ts';

const app = new Hono();
app.use('*', localOnly());
app.all('/', (c) => c.text('in'));
const ask = async (headers: Record<string, string>, method = 'GET') =>
  (await app.request('http://localhost:4310/', { method, headers })).status;

describe('localOnly', () => {
  it.each(['localhost:4310', '127.0.0.1:4310', '[::1]:4310'])('lets this machine in at %s', async (host) => {
    expect(await ask({ host })).toBe(200);
    expect(await ask({ host, origin: `http://${host}` }, 'POST')).toBe(200);
  });

  it('turns away a website’s name that resolves to this machine', async () => {
    expect(await ask({ host: 'evil.example:4310' })).toBe(403);
    expect(await ask({ host: 'localhost.evil.example' })).toBe(403);
  });

  it('turns away requests from other sites’ pages, another local port included', async () => {
    const host = 'localhost:4310';
    for (const origin of ['https://evil.example', 'http://localhost:3000', 'null'])
      expect(await ask({ host, origin }, 'POST')).toBe(403);
  });
});
