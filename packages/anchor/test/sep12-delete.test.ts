import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { CustomerView } from '../src/sep12/kyc.ts';
import { call, login, testConfig } from './helpers.ts';

const config = testConfig();
const sender = { first_name: 'Ana', last_name: 'Cruz', email_address: 'ana@example.com' };

async function setup() {
  const app = createApp({ config });
  const client = Keypair.random();
  const token = await login(app, client);
  return { app, client, token };
}

async function status(app: ReturnType<typeof createApp>, token: string, query = '') {
  return ((await (await call(app, 'GET', `/sep12/customer${query}`, token)).json()) as CustomerView).status;
}

describe('SEP-12 DELETE /customer/{account}', () => {
  it('forgets every type stored for the account', async () => {
    const { app, client, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, sender);
    await call(app, 'PUT', '/sep12/customer', token, { ...sender, type: 'sep31-receiver' });
    const res = await call(app, 'DELETE', `/sep12/customer/${client.publicKey()}`, token);
    expect(res.status).toBe(200);
    expect(await status(app, token)).toBe('NEEDS_INFO');
  });

  it('deletes only the memo it is given', async () => {
    const { app, client, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, sender);
    await call(app, 'PUT', '/sep12/customer', token, { ...sender, memo: '7' });
    const res = await call(app, 'DELETE', `/sep12/customer/${client.publicKey()}`, token, { memo: '7' });
    expect(res.status).toBe(200);
    expect(await status(app, token, '?memo=7')).toBe('NEEDS_INFO');
    expect(await status(app, token)).toBe('ACCEPTED');
  });

  it('answers 404 when there is nothing to delete', async () => {
    const { app, client, token } = await setup();
    const res = await call(app, 'DELETE', `/sep12/customer/${client.publicKey()}`, token);
    expect(res.status).toBe(404);
  });

  it('answers 401 for another account or a missing token', async () => {
    const { app, client, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, sender);
    const stranger = await login(app, Keypair.random());
    expect((await call(app, 'DELETE', `/sep12/customer/${client.publicKey()}`, stranger)).status).toBe(401);
    expect((await call(app, 'DELETE', `/sep12/customer/${client.publicKey()}`, null)).status).toBe(401);
    expect(await status(app, token)).toBe('ACCEPTED');
  });

  it('answers 401 when a memo token names another memo', async () => {
    const { app } = await setup();
    const client = Keypair.random();
    const token = await login(app, client, `account=${client.publicKey()}&memo=42`);
    await call(app, 'PUT', '/sep12/customer', token, sender);
    const res = await call(app, 'DELETE', `/sep12/customer/${client.publicKey()}`, token, { memo: '43' });
    expect(res.status).toBe(401);
  });
});
