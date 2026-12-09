import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import type { CustomerView } from '../src/sep12/kyc.ts';
import { defaultKycRules } from '../src/sep12/rules.ts';
import { call, errorOf, login, testConfig } from './helpers.ts';

const config = testConfig();
const sender = { first_name: 'Ana', last_name: 'Cruz', email_address: 'ana@example.com' };

async function setup(kyc = defaultKycRules()) {
  let clock = Date.parse('2026-12-09T00:00:00Z');
  const calls = new MemoryCallStore();
  const app = createApp({ config, calls, kyc, now: () => clock });
  const client = Keypair.random();
  const token = await login(app, client);
  return { app, calls, client, token, tick: (ms: number) => (clock += ms) };
}

async function view(res: Response): Promise<CustomerView> {
  expect(res.status).toBe(200);
  return (await res.json()) as CustomerView;
}

describe('SEP-12 GET /customer', () => {
  it('asks an unknown customer for the fields of its type', async () => {
    const { app, token } = await setup();
    const body = await view(await call(app, 'GET', '/sep12/customer?type=sep31-receiver', token));
    expect(body.id).toBeUndefined();
    expect(body.status).toBe('NEEDS_INFO');
    expect(body.fields).toHaveProperty('bank_account_number');
  });

  it('defaults the type to sep31-sender', async () => {
    const { app, token } = await setup();
    const body = await view(await call(app, 'GET', '/sep12/customer', token));
    expect(body.fields).toHaveProperty('email_address');
  });

  it('needs a SEP-10 token', async () => {
    const { app } = await setup();
    const res = await call(app, 'GET', '/sep12/customer', null);
    expect(res.status).toBe(401);
  });

  it('refuses an account other than the token’s with 403', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'GET', `/sep12/customer?account=${Keypair.random().publicKey()}`, token);
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toBe('account does not match the SEP-10 token');
  });

  it('refuses an unknown type with 400', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'GET', '/sep12/customer?type=sep6', token);
    expect(res.status).toBe(400);
  });

  it('answers 404 for an id it does not know', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'GET', '/sep12/customer?id=nope', token);
    expect(res.status).toBe(404);
  });
});

describe('SEP-12 PUT /customer', () => {
  it('registers a customer and answers 202 with its id', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'PUT', '/sep12/customer', token, { ...sender, type: 'sep31-sender' });
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    const body = await view(await call(app, 'GET', `/sep12/customer?id=${id}`, token));
    expect(body).toMatchObject({ id, status: 'ACCEPTED' });
  });

  it('updates the same customer across calls, found by account and type', async () => {
    const { app, token } = await setup();
    const first = (await (
      await call(app, 'PUT', '/sep12/customer', token, { first_name: 'Ana' })
    ).json()) as {
      id: string;
    };
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('NEEDS_INFO');
    const second = (await (
      await call(app, 'PUT', '/sep12/customer', token, {
        last_name: 'Cruz',
        email_address: 'ana@example.com',
      })
    ).json()) as { id: string };
    expect(second.id).toBe(first.id);
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('ACCEPTED');
  });

  it('keeps a separate status per type', async () => {
    const { app, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, { ...sender, type: 'sep31-sender' });
    const receiver = await view(await call(app, 'GET', '/sep12/customer?type=sep31-receiver', token));
    expect(receiver.status).toBe('NEEDS_INFO');
    expect(receiver.id).toBeUndefined();
  });

  it('walks NEEDS_INFO → PROCESSING → ACCEPTED on the injected clock', async () => {
    const { app, token, tick } = await setup(defaultKycRules({ processingSeconds: 60 }));
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('NEEDS_INFO');
    await call(app, 'PUT', '/sep12/customer', token, sender);
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('PROCESSING');
    tick(60_000);
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('ACCEPTED');
  });

  it('walks PROCESSING → REJECTED with a message', async () => {
    const kyc = defaultKycRules({
      processingSeconds: 5,
      outcome: { status: 'REJECTED', message: 'Name matches a sanctions list' },
    });
    const { app, token, tick } = await setup(kyc);
    await call(app, 'PUT', '/sep12/customer', token, sender);
    tick(5_000);
    const body = await view(await call(app, 'GET', '/sep12/customer', token));
    expect(body).toMatchObject({ status: 'REJECTED', message: 'Name matches a sanctions list' });
  });

  it('sees rule changes on the next request', async () => {
    const kyc = defaultKycRules();
    const { app, token } = await setup(kyc);
    await call(app, 'PUT', '/sep12/customer', token, sender);
    kyc.outcome = { status: 'REJECTED', message: 'Changed by a scenario' };
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('REJECTED');
  });

  it('accepts form-encoded and multipart bodies', async () => {
    const { app, token } = await setup();
    const form = new FormData();
    form.set('first_name', 'Ana');
    form.set('photo_id_front', new File(['jpeg'], 'id.jpg', { type: 'image/jpeg' }));
    const multipart = await app.request('/sep12/customer', {
      method: 'PUT',
      body: form,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(multipart.status).toBe(202);
    const encoded = await app.request('/sep12/customer', {
      method: 'PUT',
      body: new URLSearchParams({ last_name: 'Cruz', email_address: 'ana@example.com' }),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(encoded.status).toBe(202);
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('ACCEPTED');
  });

  it('stores a shared account’s users under their memos', async () => {
    const { app, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, { ...sender, memo: '7', memo_type: 'id' });
    expect((await view(await call(app, 'GET', '/sep12/customer?memo=7', token))).status).toBe('ACCEPTED');
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('NEEDS_INFO');
  });

  it('keeps a memo token to its own memo', async () => {
    const { app } = await setup();
    const client = Keypair.random();
    const token = await login(app, client, `account=${client.publicKey()}&memo=42`);
    const res = await call(app, 'PUT', '/sep12/customer', token, { ...sender, memo: '43' });
    expect(res.status).toBe(403);
    expect((await call(app, 'PUT', '/sep12/customer', token, sender)).status).toBe(202);
    expect((await view(await call(app, 'GET', '/sep12/customer?memo=42', token))).status).toBe('ACCEPTED');
  });

  it('refuses a bad value with 400 and stores nothing', async () => {
    const { app, token } = await setup();
    const res = await call(app, 'PUT', '/sep12/customer', token, { ...sender, email_address: 'nope' });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe('email_address must be an email address');
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).id).toBeUndefined();
  });

  it('refuses malformed JSON with 400', async () => {
    const { app, token } = await setup();
    const res = await app.request('/sep12/customer', {
      method: 'PUT',
      body: '{',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
  });

  it('answers 404 for another account’s id', async () => {
    const { app, token } = await setup();
    const { id } = (await (await call(app, 'PUT', '/sep12/customer', token, sender)).json()) as {
      id: string;
    };
    const stranger = await login(app, Keypair.random());
    expect((await call(app, 'PUT', '/sep12/customer', stranger, { id, first_name: 'Eve' })).status).toBe(404);
    expect((await call(app, 'GET', `/sep12/customer?id=${id}`, stranger)).status).toBe(404);
  });

  it('shows a rejected field and accepts its correction', async () => {
    const { app, token } = await setup(
      defaultKycRules({ rejectFields: { last_name: 'Does not match the ID' } }),
    );
    await call(app, 'PUT', '/sep12/customer', token, sender);
    const body = await view(await call(app, 'GET', '/sep12/customer', token));
    expect(body.status).toBe('NEEDS_INFO');
    expect(body.provided_fields?.last_name).toMatchObject({
      status: 'REJECTED',
      error: 'Does not match the ID',
    });
    await call(app, 'PUT', '/sep12/customer', token, { last_name: 'Cruz-Reyes' });
    expect((await view(await call(app, 'GET', '/sep12/customer', token))).status).toBe('ACCEPTED');
  });

  it('records the calls as SEP-12 with the account', async () => {
    const { app, calls, client, token } = await setup();
    await call(app, 'PUT', '/sep12/customer', token, sender);
    await call(app, 'GET', '/sep12/customer', token);
    const recorded = calls.list({ sep: 'SEP-12' });
    expect(recorded.map((r) => `${r.method} ${r.status}`)).toEqual(['GET 200', 'PUT 202']);
    expect(recorded[1]).toMatchObject({ account: client.publicKey(), path: '/sep12/customer' });
    expect(recorded[1]?.requestBody).toContain('ana@example.com');
  });
});
