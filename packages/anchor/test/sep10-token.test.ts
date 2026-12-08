import { Account, Keypair, MuxedAccount, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { readToken } from '../src/sep10/token.ts';
import { testConfig } from './helpers.ts';

const config = testConfig();

async function getChallenge(app: ReturnType<typeof createApp>, query: string): Promise<string> {
  const body = (await (await app.request(`/auth?${query}`)).json()) as { transaction: string };
  return body.transaction;
}

function signWith(xdr: string, ...signers: Keypair[]): string {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  signers.forEach((k) => tx.sign(k));
  return tx.toXDR();
}

function post(app: ReturnType<typeof createApp>, transaction: string, form = false) {
  return form
    ? app.request('/auth', {
        method: 'POST',
        body: new URLSearchParams({ transaction }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      })
    : app.request('/auth', {
        method: 'POST',
        body: JSON.stringify({ transaction }),
        headers: { 'content-type': 'application/json' },
      });
}

afterEach(() => vi.useRealTimers());

describe('SEP-10 POST /auth', () => {
  it('exchanges a client-signed challenge for a JWT', async () => {
    const client = Keypair.random();
    const app = createApp({ config });
    const res = await post(app, signWith(await getChallenge(app, `account=${client.publicKey()}`), client));
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const claims = await readToken(config, token);
    expect(claims).toMatchObject({ sub: client.publicKey(), iss: 'https://acme.prova.test/auth' });
    expect(claims!.exp - claims!.iat).toBe(config.jwtTtlSeconds);
  });

  it('accepts a form-encoded body', async () => {
    const client = Keypair.random();
    const app = createApp({ config });
    const res = await post(
      app,
      signWith(await getChallenge(app, `account=${client.publicKey()}`), client),
      true,
    );
    expect(res.status).toBe(200);
  });

  it('puts the memo in the subject', async () => {
    const client = Keypair.random();
    const app = createApp({ config });
    const res = await post(
      app,
      signWith(await getChallenge(app, `account=${client.publicKey()}&memo=42`), client),
    );
    const { token } = (await res.json()) as { token: string };
    expect((await readToken(config, token))?.sub).toBe(`${client.publicKey()}:42`);
  });

  it('authenticates a muxed account signed by its base key', async () => {
    const client = Keypair.random();
    const muxed = new MuxedAccount(new Account(client.publicKey(), '0'), '9').accountId();
    const app = createApp({ config });
    const res = await post(app, signWith(await getChallenge(app, `account=${muxed}`), client));
    const { token } = (await res.json()) as { token: string };
    expect((await readToken(config, token))?.sub).toBe(muxed);
  });

  it('records the authenticated account on the call', async () => {
    const client = Keypair.random();
    const calls = new MemoryCallStore();
    const app = createApp({ config, calls });
    await post(app, signWith(await getChallenge(app, `account=${client.publicKey()}`), client));
    expect(calls.list({ sep: 'SEP-10' })[0]).toMatchObject({
      method: 'POST',
      status: 200,
      account: client.publicKey(),
    });
  });

  it('refuses a challenge the client did not sign', async () => {
    const client = Keypair.random();
    const app = createApp({ config });
    const res = await post(app, await getChallenge(app, `account=${client.publicKey()}`));
    expect(res.status).toBe(400);
  });

  it('refuses a challenge signed by someone else', async () => {
    const client = Keypair.random();
    const app = createApp({ config });
    const res = await post(
      app,
      signWith(await getChallenge(app, `account=${client.publicKey()}`), Keypair.random()),
    );
    expect(res.status).toBe(400);
  });

  it('refuses a challenge used twice', async () => {
    const client = Keypair.random();
    const app = createApp({ config });
    const signed = signWith(await getChallenge(app, `account=${client.publicKey()}`), client);
    expect((await post(app, signed)).status).toBe(200);
    const again = await post(app, signed);
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: string }).error).toContain('already used');
  });

  it('refuses an expired challenge', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
    const client = Keypair.random();
    const app = createApp({ config });
    const signed = signWith(await getChallenge(app, `account=${client.publicKey()}`), client);
    vi.setSystemTime(new Date('2026-12-08T00:15:01Z'));
    const res = await post(app, signed);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain('expired');
  });

  it('refuses a missing transaction', async () => {
    const res = await createApp({ config }).request('/auth', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('transaction is required');
  });
});
