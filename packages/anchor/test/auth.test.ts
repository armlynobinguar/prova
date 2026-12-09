import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { requireAuth } from '../src/auth/require.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { claimsFor, issueToken } from '../src/sep10/token.ts';
import { testConfig } from './helpers.ts';

const config = testConfig();

function protectedApp(calls = new MemoryCallStore()) {
  const app = createApp({ config, calls });
  app.get('/sep31/whoami', requireAuth(config), (c) => c.json({ account: c.get('account') }));
  return app;
}

async function login(app: ReturnType<typeof createApp>, client: Keypair): Promise<string> {
  const { transaction } = (await (await app.request(`/auth?account=${client.publicKey()}`)).json()) as {
    transaction: string;
  };
  const tx = TransactionBuilder.fromXDR(transaction, Networks.TESTNET);
  tx.sign(client);
  const res = await app.request('/auth', {
    method: 'POST',
    body: JSON.stringify({ transaction: tx.toXDR() }),
    headers: { 'content-type': 'application/json' },
  });
  return ((await res.json()) as { token: string }).token;
}

afterEach(() => vi.useRealTimers());

describe('requireAuth', () => {
  it('lets a SEP-10 token through and records the account', async () => {
    const client = Keypair.random();
    const calls = new MemoryCallStore();
    const app = protectedApp(calls);
    const token = await login(app, client);
    const res = await app.request('/sep31/whoami', { headers: { authorization: `Bearer ${token}` } });
    expect(await res.json()).toEqual({ account: client.publicKey() });
    expect(calls.list({ sep: 'SEP-31' })[0]?.account).toBe(client.publicKey());
  });

  it('refuses a missing token', async () => {
    const res = await protectedApp().request('/sep31/whoami');
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toContain('Missing SEP-10 token');
  });

  it('refuses a token signed with another secret', async () => {
    const other = testConfig({ PROVA_JWT_SECRET: 'y'.repeat(48) });
    const token = await issueToken(
      other,
      claimsFor(
        other,
        { account: Keypair.random().publicKey(), memo: null, challengeHash: 'h' },
        Math.floor(Date.now() / 1000),
      ),
    );
    const res = await protectedApp().request('/sep31/whoami', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(401);
  });

  it('answers with the status a SEP asks for', async () => {
    const app = createApp({ config });
    app.get('/sep38/whoami', requireAuth(config, { status: 403 }), (c) => c.json({}));
    const res = await app.request('/sep38/whoami', { headers: { authorization: 'Bearer nope' } });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toContain('Invalid or expired');
  });

  it('refuses an expired token', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
    const app = protectedApp();
    const token = await login(app, Keypair.random());
    vi.setSystemTime(new Date('2026-12-09T00:00:01Z'));
    const res = await app.request('/sep31/whoami', { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(401);
  });
});
