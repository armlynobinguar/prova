import { verifyCallback } from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { checkReceiver } from '../src/dashboard/callbacks.ts';
import { dataRoutes } from '../src/dashboard/routes.ts';
import type { ReceiverCheck } from '../src/dashboard/types.ts';
import { RunStore } from '../src/runs/store.ts';

const key = Keypair.random();
const URL_ = 'http://localhost:3000/callbacks';

/** A receiver that does what a careful one does. */
const careful = async (url: string, init: RequestInit) => {
  const body = String(init.body);
  const header = new Headers(init.headers).get('signature') ?? '';
  const check = verifyCallback(header, key.publicKey(), url, body, Math.floor(Date.now() / 1000));
  return new Response(check.ok ? 'ok' : check.error, { status: check.ok ? 200 : 401 });
};

describe('checkReceiver', () => {
  it('strikes a receiver that checks signatures and their age', async () => {
    const check = await checkReceiver(URL_, { secret: key.secret(), fetch: careful });
    expect(check).toMatchObject({ url: URL_, signingKey: key.publicKey(), struck: 5, refused: 0 });
    expect(check.probes.map((p) => [p.id, p.status, p.reason])).toEqual([
      ['signed', 200, 'Took it with 200'],
      ['repeat', 200, 'Took it with 200'],
      ['wrong-key', 401, 'Refused it with 401'],
      ['stale', 401, 'Refused it with 401'],
      ['tampered', 401, 'Refused it with 401'],
    ]);
    expect(check.probes[0]!.request.headers.signature).toMatch(/^t=\d+, s=/);
    expect(check.probes[2]!.responseBody).toBe('The signature does not match the anchor signing key');
  });

  it('refuses a receiver that takes anything', async () => {
    const check = await checkReceiver(URL_, {
      secret: key.secret(),
      fetch: async () => new Response(null, { status: 204 }),
    });
    expect(check.refused).toBe(3);
    expect(check.probes[2]!.reason).toBe('Took it with 204: it should have refused');
  });

  it('says when the receiver fails or isn’t there', async () => {
    const down = await checkReceiver(URL_, {
      secret: key.secret(),
      fetch: async () => {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:3000') });
      },
    });
    expect(down.probes[0]!.reason).toBe('Couldn’t reach it: connect ECONNREFUSED 127.0.0.1:3000');
    const broken = await checkReceiver(URL_, {
      secret: key.secret(),
      fetch: async () => new Response('', { status: 500 }),
    });
    expect(broken.probes[3]!.reason).toBe('Answered 500: a receiver should decide, not fail');
  });

  it('only sends to http and https', async () => {
    await expect(checkReceiver('file:///etc/passwd', { secret: key.secret() })).rejects.toThrow(
      /http or https/,
    );
  });
});

describe('the checker in the dashboard', () => {
  const store = new RunStore('unused');
  const app = dataRoutes({ store, jobs: null, app: null, callbackSecret: key.secret(), fetch: careful });
  const post = (body: unknown) =>
    app.request('/callbacks/check', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    });

  it('names the key it signs with, and checks a receiver', async () => {
    expect(await (await app.request('/callbacks/key.json')).json()).toEqual({ signingKey: key.publicKey() });
    const res = await post({ url: URL_ });
    expect(((await res.json()) as ReceiverCheck).struck).toBe(5);
  });

  it('explains a request it can’t check', async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ url: 'ftp://x' })).status).toBe(400);
    const without = dataRoutes({ store, jobs: null, app: null });
    expect((await without.request('/callbacks/key.json')).status).toBe(404);
  });
});
