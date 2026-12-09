// The "Use it in your tests" example from docs/GUIDE.md, kept here so CI checks it still works.
// If you change this file, update the guide's snippet too (and the other way round).
import { Keypair } from '@stellar/stellar-sdk';
import { expect, it } from 'vitest';
import { createApp, defaultKycRules, loadConfig, marketFromConfig } from '../src/index.ts';
import { login } from './helpers.ts';

it('README: a rejected receiver and a rate that moves', async () => {
  let now = Date.now();
  const config = loadConfig({
    PROVA_PUBLIC_URL: 'http://localhost:8080',
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
  });
  const kyc = defaultKycRules();
  const market = marketFromConfig(config);
  const app = createApp({ config, kyc, market, now: () => now });

  const auth = { authorization: `Bearer ${await login(app, Keypair.random())}` };
  const json = { ...auth, 'content-type': 'application/json' };

  // The anchor's compliance desk turns every receiver down.
  kyc.outcomeByType['sep31-receiver'] = { status: 'REJECTED', message: 'Receiver failed screening' };
  await app.request('/sep12/customer', {
    method: 'PUT',
    headers: json,
    body: JSON.stringify({
      type: 'sep31-receiver',
      first_name: 'Ana',
      last_name: 'Reyes',
      bank_account_number: '1234567890',
      bank_number: '010',
    }),
  });
  const receiver = await app.request('/sep12/customer?type=sep31-receiver', { headers: auth });
  expect(await receiver.json()).toMatchObject({ status: 'REJECTED', message: 'Receiver failed screening' });

  // A firm quote keeps its price when the peso moves...
  const order = {
    context: 'sep31',
    sell_asset: `stellar:USDC:${config.usdcIssuer}`,
    buy_asset: 'iso4217:PHP',
    sell_amount: '100',
    buy_delivery_method: 'bank_account',
  };
  type Quote = { id: string; buy_amount: string; expires_at: string };
  const quote = (await (
    await app.request('/sep38/quote', { method: 'POST', headers: json, body: JSON.stringify(order) })
  ).json()) as Quote;
  market.assets.find((a) => a.asset === 'iso4217:PHP')!.perUsd = '60';
  const again = (await (await app.request(`/sep38/quote/${quote.id}`, { headers: auth })).json()) as Quote;
  expect(again.buy_amount).toBe(quote.buy_amount);

  // ...and expires on the second the clock passes expires_at.
  now = Date.parse(quote.expires_at) + 1;
  expect(Date.parse(again.expires_at)).toBeLessThan(now);
});
