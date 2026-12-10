import { Keypair } from '@stellar/stellar-sdk';
import { createAnchor } from '../src/app.ts';
import { MemoryCallbackLog, type Fetch } from '../src/callbacks/send.ts';
import { defaultKycRules, type KycRules } from '../src/sep12/rules.ts';
import { defaultSep31Rules, type Sep31Rules } from '../src/sep31/rules.ts';
import { call, login, testConfig } from './helpers.ts';

export const config = testConfig();
export const USDC = `stellar:USDC:${config.usdcIssuer}`;

export const SENDER = {
  type: 'sep31-sender',
  first_name: 'Ana',
  last_name: 'Cruz',
  email_address: 'ana@example.com',
};
export const RECEIVER = {
  type: 'sep31-receiver',
  first_name: 'Ben',
  last_name: 'Reyes',
  bank_account_number: '1234567890',
  bank_number: '010',
};

export interface Sent {
  url: string;
  body: string;
  signature: string;
}

/** A logged-in sending anchor with an ACCEPTED sender and receiver, and a clock to move. */
export async function sep31Setup(o: { sep31?: Partial<Sep31Rules>; kyc?: KycRules } = {}) {
  let clock = Date.parse('2026-12-10T00:00:00Z');
  const sent: Sent[] = [];
  const fetch: Fetch = async (url, init) => {
    sent.push({
      url,
      body: String(init.body),
      signature: (init.headers as Record<string, string>).signature!,
    });
    return new Response(null, { status: 200 });
  };
  const sep31 = defaultSep31Rules(o.sep31);
  const callbacks = new MemoryCallbackLog();
  const { app, desk } = createAnchor({
    config,
    sep31,
    callbacks,
    kyc: o.kyc ?? defaultKycRules(),
    fetch,
    now: () => clock,
  });
  const client = Keypair.random();
  const token = await login(app, client);
  const customer = async (fields: Record<string, string>) => {
    const res = await call(app, 'PUT', '/sep12/customer', token, fields);
    return ((await res.json()) as { id: string }).id;
  };
  const senderId = await customer(SENDER);
  const receiverId = await customer(RECEIVER);
  return {
    app,
    desk,
    token,
    client,
    sep31,
    sent,
    callbacks,
    senderId,
    receiverId,
    customer,
    now: () => clock,
    advance: (seconds: number) => (clock += seconds * 1000),
  };
}
