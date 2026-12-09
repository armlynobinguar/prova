import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { marketFromConfig } from '../src/sep38/market.ts';
import { MemoryQuoteStore, usableQuote } from '../src/sep38/quotes.ts';
import type { QuoteBody } from '../src/sep38/quotes.ts';
import { call, errorOf, login, testConfig } from './helpers.ts';

const config = testConfig();
const USDC = `stellar:USDC:${config.usdcIssuer}`;
const start = Date.parse('2026-12-09T00:00:00Z');
const order = {
  context: 'sep31',
  sell_asset: USDC,
  buy_asset: 'iso4217:PHP',
  sell_amount: '100',
  buy_delivery_method: 'bank_account',
};

async function setup() {
  let clock = start;
  const calls = new MemoryCallStore();
  const quotes = new MemoryQuoteStore();
  const market = marketFromConfig(config);
  const app = createApp({ config, calls, quotes, market, now: () => clock });
  const client = Keypair.random();
  const token = await login(app, client);
  return { app, calls, quotes, market, client, token, now: () => clock, tick: (ms: number) => (clock += ms) };
}

describe('SEP-38 POST /quote', () => {
  it('issues a firm quote that expires after the configured lifetime', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'POST', '/sep38/quote', token, order);
    expect(res.status).toBe(201);
    const quote = (await res.json()) as QuoteBody;
    expect(quote).toMatchObject({
      expires_at: '2026-12-09T00:05:00.000Z',
      sell_asset: USDC,
      sell_amount: '100',
      buy_asset: 'iso4217:PHP',
      buy_amount: '5795.87',
      buy_delivery_method: 'bank_account',
      price: '0.017167382',
    });
    expect(quote.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(quote.total_price).toBeDefined();
    expect(quote.fee.total).toBeDefined();
  });

  it('takes form-encoded bodies', async () => {
    const { app, token } = await setup();
    const res = await app.request('/sep38/quote', {
      method: 'POST',
      body: new URLSearchParams(order),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(res.status).toBe(201);
  });

  it('honours an expire_after within the lifetime', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'POST', '/sep38/quote', token, {
      ...order,
      expire_after: '2026-12-09T00:04:00Z',
    });
    expect(res.status).toBe(201);
    expect(((await res.json()) as QuoteBody).expires_at).toBe('2026-12-09T00:05:00.000Z');
  });

  it('refuses an expire_after it cannot honour, or cannot read, with 400', async () => {
    const { app, token } = await setup();
    const late = await call(app, 'POST', '/sep38/quote', token, {
      ...order,
      expire_after: '2026-12-09T01:00:00Z',
    });
    expect(late.status).toBe(400);
    expect(await errorOf(late)).toContain('too late');
    const bad = await call(app, 'POST', '/sep38/quote', token, { ...order, expire_after: 'tomorrow' });
    expect(bad.status).toBe(400);
  });

  it('refuses incomplete orders with 400', async () => {
    const { app, token } = await setup();
    const noContext: Partial<typeof order> = { ...order };
    delete noContext.context;
    const noMethod: Partial<typeof order> = { ...order };
    delete noMethod.buy_delivery_method;
    expect(await errorOf(await call(app, 'POST', '/sep38/quote', token, noContext))).toContain('context');
    expect(await errorOf(await call(app, 'POST', '/sep38/quote', token, noMethod))).toContain(
      'buy_delivery_method',
    );
    expect((await call(app, 'POST', '/sep38/quote', token, { ...order, sell_amount: '0' })).status).toBe(400);
  });

  it('answers 403, not 401, without a valid token', async () => {
    const { app } = await setup();
    expect((await call(app, 'POST', '/sep38/quote', null, order)).status).toBe(403);
    expect((await call(app, 'POST', '/sep38/quote', 'forged', order)).status).toBe(403);
  });

  it('keeps its price when the market moves', async () => {
    const { app, token, market } = await setup();
    const first = (await (await call(app, 'POST', '/sep38/quote', token, order)).json()) as QuoteBody;
    market.assets.find((a) => a.asset === 'iso4217:PHP')!.perUsd = '50';
    const moved = (await (await call(app, 'POST', '/sep38/quote', token, order)).json()) as QuoteBody;
    expect(moved.buy_amount).toBe('4975');
    const again = (await (await call(app, 'GET', `/sep38/quote/${first.id}`, token)).json()) as QuoteBody;
    expect(again.buy_amount).toBe('5795.87');
  });
});

describe('SEP-38 GET /quote/:id', () => {
  it('returns the quote to the account that asked for it', async () => {
    const { app, token } = await setup();
    const created = (await (await call(app, 'POST', '/sep38/quote', token, order)).json()) as QuoteBody;
    const res = await call(app, 'GET', `/sep38/quote/${created.id}`, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(created);
  });

  it('answers 404 for an unknown id or another account’s quote', async () => {
    const { app, token } = await setup();
    const created = (await (await call(app, 'POST', '/sep38/quote', token, order)).json()) as QuoteBody;
    const stranger = await login(app, Keypair.random());
    expect((await call(app, 'GET', `/sep38/quote/${created.id}`, stranger)).status).toBe(404);
    expect((await call(app, 'GET', '/sep38/quote/nope', token)).status).toBe(404);
  });

  it('answers 403 without a token', async () => {
    const { app } = await setup();
    expect((await call(app, 'GET', '/sep38/quote/nope', null)).status).toBe(403);
  });

  it('still returns an expired quote, which can no longer be used', async () => {
    const { app, client, quotes, token, now, tick } = await setup();
    const created = (await (await call(app, 'POST', '/sep38/quote', token, order)).json()) as QuoteBody;
    expect(usableQuote(quotes, created.id, client.publicKey(), now())).toMatchObject({ ok: true });
    tick(5 * 60 * 1000);
    expect((await call(app, 'GET', `/sep38/quote/${created.id}`, token)).status).toBe(200);
    expect(usableQuote(quotes, created.id, client.publicKey(), now())).toMatchObject({
      ok: false,
      status: 400,
      error: `Quote ${created.id} expired at 2026-12-09T00:05:00.000Z`,
    });
  });

  it('records quote calls as SEP-38 with the account', async () => {
    const { app, calls, client, token } = await setup();
    await call(app, 'POST', '/sep38/quote', token, order);
    expect(calls.list({ sep: 'SEP-38' })[0]).toMatchObject({
      method: 'POST',
      path: '/sep38/quote',
      status: 201,
      account: client.publicKey(),
    });
  });
});
