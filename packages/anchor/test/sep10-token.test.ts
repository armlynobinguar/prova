import { Account, Keypair, MuxedAccount, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { readToken } from '../src/sep10/token.ts';
import { login, testConfig } from './helpers.ts';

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
    const claims = await readToken(config, token, Math.floor(Date.now() / 1000));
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
    expect((await readToken(config, token, Math.floor(Date.now() / 1000)))?.sub).toBe(
      `${client.publicKey()}:42`,
    );
  });

  it('authenticates a muxed account signed by its base key', async () => {
    const client = Keypair.random();
    const muxed = new MuxedAccount(new Account(client.publicKey(), '0'), '9').accountId();
    const app = createApp({ config });
    const res = await post(app, signWith(await getChallenge(app, `account=${muxed}`), client));
    const { token } = (await res.json()) as { token: string };
    expect((await readToken(config, token, Math.floor(Date.now() / 1000)))?.sub).toBe(muxed);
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

describe('readToken on the anchor clock', () => {
  it('expires a token by the anchor clock, not the machine clock', async () => {
    const config = testConfig({ PROVA_JWT_TTL_SECONDS: '60' });
    let clock = Date.parse('2020-01-01T00:00:00Z');
    const app = createApp({ config, now: () => clock });
    const token = await login(app, Keypair.random());
    const at = () => Math.floor(clock / 1000);
    expect(await readToken(config, token, at())).not.toBeNull();
    clock += 59_000;
    expect(await readToken(config, token, at())).not.toBeNull();
    clock += 1_000;
    expect(await readToken(config, token, at())).toBeNull();
  });

  it('refuses tampered and malformed tokens', async () => {
    const config = testConfig();
    const app = createApp({ config });
    const token = await login(app, Keypair.random());
    const now = Math.floor(Date.now() / 1000);
    const [h, p, s] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), sub: 'GEVIL' }),
    ).toString('base64url');
    expect(await readToken(config, `${h}.${forged}.${s}`, now)).toBeNull();
    expect(await readToken(config, 'not.a.token', now)).toBeNull();
    expect(await readToken(config, 'nope', now)).toBeNull();
    expect(await readToken(testConfig({ PROVA_JWT_SECRET: 'y'.repeat(48) }), token, now)).toBeNull();
  });
});
