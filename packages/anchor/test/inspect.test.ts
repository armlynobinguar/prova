import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { defaultKycRules } from '../src/sep12/rules.ts';
import { call, login, testConfig } from './helpers.ts';

const config = testConfig();

describe('Prova inspection of SEP-12 and SEP-38 state', () => {
  it('lists customers with their current status, and clears them', async () => {
    let clock = Date.now();
    const app = createApp({ config, kyc: defaultKycRules({ processingSeconds: 10 }), now: () => clock });
    const client = Keypair.random();
    const token = await login(app, client);
    await call(app, 'PUT', '/sep12/customer', token, {
      first_name: 'Ana',
      last_name: 'Cruz',
      email_address: 'ana@example.com',
    });
    const list = async () =>
      (
        (await (await app.request('/_prova/customers')).json()) as {
          customers: { status: string; account: string }[];
        }
      ).customers;
    expect(await list()).toMatchObject([{ account: client.publicKey(), status: 'PROCESSING' }]);
    clock += 10_000;
    expect((await list())[0]?.status).toBe('ACCEPTED');
    expect((await app.request('/_prova/customers', { method: 'DELETE' })).status).toBe(204);
    expect(await list()).toEqual([]);
  });

  it('lists quotes with who asked and whether they expired, and clears them', async () => {
    let clock = Date.now();
    const app = createApp({ config, now: () => clock });
    const client = Keypair.random();
    const token = await login(app, client);
    await call(app, 'POST', '/sep38/quote', token, {
      context: 'sep31',
      sell_asset: `stellar:USDC:${config.usdcIssuer}`,
      buy_asset: 'iso4217:USD',
      sell_amount: '10',
      buy_delivery_method: 'bank_account',
    });
    const list = async () =>
      (
        (await (await app.request('/_prova/quotes')).json()) as {
          quotes: { sub: string; expired: boolean }[];
        }
      ).quotes;
    expect(await list()).toMatchObject([{ sub: client.publicKey(), expired: false }]);
    clock += config.quoteTtlSeconds * 1000;
    expect((await list())[0]?.expired).toBe(true);
    await app.request('/_prova/quotes', { method: 'DELETE' });
    expect(await list()).toEqual([]);
  });

  it('does not record inspection calls', async () => {
    const calls = new MemoryCallStore();
    const app = createApp({ config, calls });
    await app.request('/_prova/customers');
    await app.request('/_prova/quotes');
    expect(calls.list()).toEqual([]);
  });
});
