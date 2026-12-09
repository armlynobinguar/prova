import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { CustomerView } from '../src/sep12/kyc.ts';
import { defaultKycRules } from '../src/sep12/rules.ts';
import { call, errorOf, login, testConfig } from './helpers.ts';

const config = testConfig();
const sender = {
  first_name: 'Ana',
  last_name: 'Cruz',
  email_address: 'ana@example.com',
  mobile_number: '+639171234567',
};

async function setup() {
  const app = createApp({ config, kyc: defaultKycRules({ verifyFields: ['mobile_number'] }) });
  const token = await login(app, Keypair.random());
  const { id } = (await (await call(app, 'PUT', '/sep12/customer', token, sender)).json()) as { id: string };
  return { app, token, id };
}

describe('SEP-12 PUT /customer/verification', () => {
  it('holds the customer until the code arrives, then answers with the new status', async () => {
    const { app, token, id } = await setup();
    const before = (await (await call(app, 'GET', '/sep12/customer', token)).json()) as CustomerView;
    expect(before.status).toBe('NEEDS_INFO');
    expect(before.provided_fields?.mobile_number?.status).toBe('VERIFICATION_REQUIRED');

    const res = await call(app, 'PUT', '/sep12/customer/verification', token, {
      id,
      mobile_number_verification: '123456',
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as CustomerView).status).toBe('ACCEPTED');
  });

  it('refuses a wrong code with 400', async () => {
    const { app, token, id } = await setup();
    const res = await call(app, 'PUT', '/sep12/customer/verification', token, {
      id,
      mobile_number_verification: '999999',
    });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain('not the right code');
  });

  it('answers 404 for an unknown customer', async () => {
    const { app } = await setup();
    const stranger = await login(app, Keypair.random());
    const res = await call(app, 'PUT', '/sep12/customer/verification', stranger, {
      mobile_number_verification: '123456',
    });
    expect(res.status).toBe(404);
  });

  it('needs a SEP-10 token', async () => {
    const { app, id } = await setup();
    const res = await call(app, 'PUT', '/sep12/customer/verification', null, { id });
    expect(res.status).toBe(401);
  });
});
