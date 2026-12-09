import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCustomerStore } from '../src/sep12/store.ts';
import { call, errorOf, login, testConfig } from './helpers.ts';

const config = testConfig();

async function setup() {
  const customers = new MemoryCustomerStore();
  const app = createApp({ config, customers });
  const token = await login(app, Keypair.random());
  return { app, customers, token };
}

describe('SEP-12 PUT /customer/callback', () => {
  it('stores the callback URL on the customer, replacing the last one', async () => {
    const { app, customers, token } = await setup();
    const { id } = (await (
      await call(app, 'PUT', '/sep12/customer', token, { first_name: 'Ana' })
    ).json()) as {
      id: string;
    };
    const url = 'https://wallet.example/kyc';
    expect((await call(app, 'PUT', '/sep12/customer/callback', token, { url: `${url}/old` })).status).toBe(
      200,
    );
    expect((await call(app, 'PUT', '/sep12/customer/callback', token, { id, url })).status).toBe(200);
    expect(customers.get(id)?.callbackUrl).toBe(url);
  });

  it('refuses a missing or non-http URL with 400', async () => {
    const { app, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, { first_name: 'Ana' });
    const missing = await call(app, 'PUT', '/sep12/customer/callback', token, {});
    expect(missing.status).toBe(400);
    expect(await errorOf(missing)).toBe('url is required');
    const ftp = await call(app, 'PUT', '/sep12/customer/callback', token, { url: 'ftp://wallet.example' });
    expect(ftp.status).toBe(400);
  });

  it('answers 404 when there is no customer yet', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'PUT', '/sep12/customer/callback', token, { url: 'https://wallet.example' });
    expect(res.status).toBe(404);
  });

  it('needs a SEP-10 token', async () => {
    const { app } = await setup();
    const res = await call(app, 'PUT', '/sep12/customer/callback', null, { url: 'https://wallet.example' });
    expect(res.status).toBe(401);
  });
});
