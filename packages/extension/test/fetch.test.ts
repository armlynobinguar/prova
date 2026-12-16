import { describe, expect, it } from 'vitest';
import { Capture } from '../src/page/capture.ts';
import { PageChannel } from '../src/page/channel.ts';
import { hookFetch } from '../src/page/fetch.ts';
import { ANCHOR, settle, world } from './world.ts';

describe('hookFetch', () => {
  it('passes other requests through untouched, arguments and all', async () => {
    const seen: unknown[][] = [];
    const answer = new Response('hi');
    const host = { fetch: (async (...args: unknown[]) => (seen.push(args), answer)) as typeof fetch };
    const channel = new PageChannel(new EventTarget(), 0);
    hookFetch(host, { capture: new Capture(channel), channel, base: () => ANCHOR });
    const init = { method: 'POST', body: 'x' };
    expect(await host.fetch('/api/users', init)).toBe(answer);
    await host.fetch('/plain');
    expect(seen).toEqual([['/api/users', init], ['/plain']]);
  });

  it('gives the page its answer unread, and records the same call', async () => {
    const w = world();
    const res = await w.host.fetch(`${ANCHOR}/sep38/info`);
    expect(res.bodyUsed).toBe(false);
    expect(((await res.json()) as { assets: unknown[] }).assets.length).toBeGreaterThan(0);
    await settle();
    expect(w.calls).toMatchObject([{ sep: 'SEP-38', route: 'info', status: 200, bearer: false }]);
  });

  it('reads a Request object’s body without using it up', async () => {
    const w = world();
    const body = JSON.stringify({ transaction: 'not-xdr' });
    const res = await w.host.fetch(
      new Request(`${ANCHOR}/auth`, {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(((await res.json()) as { error: string }).error).toMatch(/Challenge rejected/);
    await settle();
    expect(w.calls[0]).toMatchObject({
      method: 'POST',
      requestBody: { transaction: 'not-xdr' },
      status: 400,
    });
  });

  it('records a request that got no answer, and still throws', async () => {
    const page = new EventTarget();
    const calls: { status: number; error: string }[] = [];
    page.addEventListener('prova:to-extension', (e) => {
      const m = JSON.parse((e as CustomEvent<string>).detail) as { call?: (typeof calls)[0] };
      if (m.call) calls.push(m.call);
    });
    const host = { fetch: (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch };
    const channel = new PageChannel(page, 0);
    hookFetch(host, { capture: new Capture(channel), channel, base: () => ANCHOR });
    await expect(host.fetch('/sep31/info')).rejects.toThrow('Failed to fetch');
    await settle();
    expect(calls).toMatchObject([{ status: 0, error: 'Failed to fetch' }]);
  });

  it('keeps nothing while paused', async () => {
    const w = world({ record: false });
    await settle();
    await w.host.fetch(`${ANCHOR}/sep38/info`);
    await settle();
    expect(w.calls).toEqual([]);
  });

  it('sends only stellar.toml to Prova when the tab is routed, even on the very first request', async () => {
    const w = world({ routeTo: ANCHOR });
    const res = await w.host.fetch('https://testanchor.stellar.org/.well-known/stellar.toml');
    expect(await res.text()).toContain(`WEB_AUTH_ENDPOINT="${ANCHOR}/auth"`);
    await w.host.fetch('https://elsewhere.test/api');
    expect(w.requested).toEqual([`${ANCHOR}/.well-known/stellar.toml`, 'https://elsewhere.test/api']);
    await settle();
    expect(w.calls[0]).toMatchObject({
      url: `${ANCHOR}/.well-known/stellar.toml`,
      routedFrom: 'https://testanchor.stellar.org/.well-known/stellar.toml',
    });
  });
});
