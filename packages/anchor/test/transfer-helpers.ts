import { Keypair } from '@stellar/stellar-sdk';
import { createAnchor } from '../src/app.ts';
import { MemoryCallbackLog, type Fetch } from '../src/callbacks/send.ts';
import { defaultKycRules, type KycRules } from '../src/sep12/rules.ts';
import { defaultTransferRules, type TransferRules } from '../src/transfer/rules.ts';
import type { TransferView } from '../src/transfer/transaction.ts';
import { call, login, testConfig } from './helpers.ts';

export const config = testConfig();
export const USDC = `stellar:USDC:${config.usdcIssuer}`;

export const PERSON = { first_name: 'Ana', last_name: 'Cruz', email_address: 'ana@example.com' };

/** A logged-in wallet on a fresh anchor, with a clock to move and helpers for SEP-24 and SEP-6. */
export async function transferSetup(o: { transfers?: Partial<TransferRules>; kyc?: KycRules } = {}) {
  let clock = Date.parse('2026-12-23T00:00:00Z');
  const sent: { url: string; body: string }[] = [];
  const fetch: Fetch = async (url, init) => {
    sent.push({ url, body: String(init.body) });
    return new Response(null, { status: 200 });
  };
  const rules = defaultTransferRules(o.transfers);
  const callbacks = new MemoryCallbackLog();
  const anchor = createAnchor({
    config,
    transferRules: rules,
    callbacks,
    kyc: o.kyc ?? defaultKycRules(),
    fetch,
    now: () => clock,
  });
  const { app } = anchor;
  const client = Keypair.random();
  const token = await login(app, client);

  /** Starts a SEP-24 flow and returns the interactive answer. */
  const interactive = async (kind: 'deposit' | 'withdraw', body: Record<string, string> = {}) => {
    const res = await call(app, 'POST', `/sep24/transactions/${kind}/interactive`, token, {
      asset_code: 'USDC',
      ...body,
    });
    return {
      res,
      body: (await res.clone().json()) as { type: string; url: string; id: string; error?: string },
    };
  };
  /** Sends the interactive page's form, as the browser would. */
  const submit = (token: string, fields: Record<string, string>) =>
    app.request('/sep24/interactive', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, ...fields }).toString(),
    });
  const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
  const stepOf = (html: string) => /data-step="([^"]+)"/.exec(html)?.[1];
  const transaction = async (sep: 'sep24' | 'sep6', id: string) => {
    const res = await call(app, 'GET', `/${sep}/transaction?id=${id}`, token);
    return ((await res.json()) as { transaction: TransferView }).transaction;
  };
  const pay = (memo: string, amount: string, extra: Record<string, string> = {}) =>
    call(app, 'POST', '/_prova/payments', null, { memo, amount, ...extra });
  const sep6 = (path: string) => call(app, 'GET', `/sep6/${path}`, token);

  return {
    ...anchor,
    rules,
    token,
    client,
    sent,
    callbacks,
    interactive,
    submit,
    tokenOf,
    stepOf,
    transaction,
    pay,
    sep6,
    now: () => clock,
    advance: (seconds: number) => {
      clock += seconds * 1000;
      anchor.transfers.tick();
    },
  };
}
