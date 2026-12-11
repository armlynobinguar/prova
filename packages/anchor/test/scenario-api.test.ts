import { Keypair, Networks, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createAnchor } from '../src/app.ts';
import { call, errorOf, login, testConfig } from './helpers.ts';
import { SENDER } from './sep31-helpers.ts';

const config = testConfig();
const USDC = `stellar:USDC:${config.usdcIssuer}`;
const T0 = Date.parse('2026-12-11T00:00:00Z');

function setup() {
  const clock = { now: T0 };
  const anchor = createAnchor({ config, now: () => clock.now });
  const start = (id: string) => call(anchor.app, 'POST', `/_prova/scenarios/${id}/start`, null);
  const stop = () => call(anchor.app, 'DELETE', '/_prova/scenarios/active', null);
  return { ...anchor, clock, start, stop };
}

const ttl = (token: string) => {
  const c = JSON.parse(atob(token.split('.')[1]!)) as { iat: number; exp: number };
  return c.exp - c.iat;
};

describe('the scenario API', () => {
  it('lists the 14 core scenarios with nothing running', async () => {
    const { app } = setup();
    const body = (await (await app.request('/_prova/scenarios')).json()) as {
      scenarios: { id: string; steps: string[] }[];
      active: unknown;
    };
    expect(body.scenarios).toHaveLength(14);
    expect(body.scenarios.find((s) => s.id === 'sep10.jwt-expires')!.steps).toEqual(['Tokens last 60 s']);
    expect(body.active).toBeNull();
  });

  it('starts a scenario, shows it as active with its fired steps, and stops it', async () => {
    const { app, start, stop } = setup();
    const res = await start('sep10.jwt-expires');
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      active: {
        id: 'sep10.jwt-expires',
        name: 'JWT expires mid-flow',
        startedAt: '2026-12-11T00:00:00.000Z',
        fired: ['Tokens last 60 s'],
      },
    });
    expect((await stop()).status).toBe(204);
    expect(await (await app.request('/_prova/scenarios/active')).json()).toEqual({ active: null });
  });

  it('refuses an unknown scenario', async () => {
    const res = await setup().start('sep99.nope');
    expect(res.status).toBe(404);
    expect(await errorOf(res)).toBe('No scenario called sep99.nope');
  });

  it('logs each step with what it changed', async () => {
    const { app, start } = setup();
    await start('sep38.quote-expires');
    const { steps } = (await (await app.request('/_prova/scenarios/log')).json()) as { steps: unknown[] };
    expect(steps).toEqual([
      {
        scenario: 'sep38.quote-expires',
        step: 'Quotes last 5 s',
        at: '2026-12-11T00:00:00.000Z',
        trigger: 'on start',
        did: ['market.quoteTtlSeconds = 5'],
      },
    ]);
    await call(app, 'DELETE', '/_prova/scenarios/log', null);
    expect(await (await app.request('/_prova/scenarios/log')).json()).toEqual({ steps: [] });
  });
});

describe('auth, KYC and quote scenarios on a live anchor', () => {
  it('JWT expires: tokens last 60 s while it runs, and a day again after', async () => {
    const { app, start, stop } = setup();
    await start('sep10.jwt-expires');
    expect(ttl(await login(app, Keypair.random()))).toBe(60);
    await stop();
    expect(ttl(await login(app, Keypair.random()))).toBe(24 * 60 * 60);
  });

  it('bad signature: the challenge is not signed by the toml’s key', async () => {
    const { app, start } = setup();
    await start('sep10.bad-signature');
    const toml = await (await app.request('/.well-known/stellar.toml')).text();
    const res = await app.request(`/auth?account=${Keypair.random().publicKey()}`);
    const { transaction } = (await res.json()) as { transaction: string };
    const signingKey = /SIGNING_KEY\s*=\s*"(G[A-Z0-9]+)"/.exec(toml)![1]!;
    const tx = TransactionBuilder.fromXDR(transaction, Networks.TESTNET) as Transaction;
    expect(tx.source).not.toBe(signingKey);
  });

  it('customer rejected: a complete customer comes back REJECTED with the reason', async () => {
    const { app, start } = setup();
    await start('sep12.rejected');
    const token = await login(app, Keypair.random());
    await call(app, 'PUT', '/sep12/customer', token, SENDER);
    const res = await call(app, 'GET', '/sep12/customer?type=sep31-sender', token);
    expect(await res.json()).toMatchObject({
      status: 'REJECTED',
      message: 'Rejected by Prova: the customer failed screening',
    });
  });

  it('needs more info: the sender is asked for birth date and address', async () => {
    const { app, start } = setup();
    await start('sep12.needs-info');
    const token = await login(app, Keypair.random());
    await call(app, 'PUT', '/sep12/customer', token, SENDER);
    const body = (await (await call(app, 'GET', '/sep12/customer?type=sep31-sender', token)).json()) as {
      status: string;
      fields: Record<string, { optional?: boolean }>;
    };
    expect(body.status).toBe('NEEDS_INFO');
    const required = Object.entries(body.fields).filter(([, f]) => !f.optional);
    expect(required.map(([name]) => name).sort()).toEqual(['address', 'birth_date']);
  });

  it('pair declined: no price for USDC to PHP until it stops', async () => {
    const { app, start, stop } = setup();
    await start('sep38.pair-declined');
    const path = `/sep38/price?sell_asset=${USDC}&buy_asset=iso4217:PHP&sell_amount=100&context=sep31`;
    expect((await app.request(path)).status).toBe(400);
    await stop();
    expect((await app.request(path)).status).toBe(200);
  });
});
