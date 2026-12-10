import { randomBytes } from 'node:crypto';
import { StrKey } from '@stellar/stellar-sdk';
import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { readBody, text } from '../body.ts';
import type { CallbackLog } from '../callbacks/send.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import type { IncomingPayment, PaymentLog } from '../payments/incoming.ts';
import { parseDecimal } from '../sep38/decimal.ts';
import type { Sep31Desk } from './desk.ts';
import type { TransactionStore } from './store.ts';

/**
 * Prova's own SEP-31 endpoints, under /_prova: every transaction with its
 * history, the payments seen, the callbacks sent, and a way to pay a
 * transaction without touching the network.
 */
export function provaSep31Routes(
  desk: Sep31Desk,
  transactions: TransactionStore,
  payments: PaymentLog,
  callbacks: CallbackLog,
  config: AnchorConfig,
  now: () => number,
) {
  const routes = new Hono<AnchorEnv>();
  const usdc = `stellar:USDC:${config.usdcIssuer}`;
  const limit = (raw: string | undefined) => Math.min(Number(raw ?? 100) || 100, 1000);

  routes.get('/transactions', (c) => {
    desk.tick();
    return c.json({
      transactions: transactions
        .list()
        .map((tx) => ({ ...desk.view(tx), sub: tx.sub, history: tx.history, callback_url: tx.callbackUrl })),
    });
  });
  routes.delete('/transactions', (c) => {
    transactions.clear();
    return c.body(null, 204);
  });

  /**
   * Simulates a payment into the receiving account, as if Horizon had seen it.
   * `memo` and `amount` are required; `asset` defaults to USDC.
   */
  routes.post('/payments', async (c) => {
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const memo = text(body.fields, 'memo');
    const amount = text(body.fields, 'amount');
    if (amount === undefined || parseDecimal(amount, 7) === null) {
      return sepError(c, 400, 'amount is required: a positive number with at most 7 decimals');
    }
    const memoType = (text(body.fields, 'memo_type') ??
      (memo === undefined ? 'none' : 'id')) as IncomingPayment['memoType'];
    if (!['none', 'id', 'text', 'hash', 'return'].includes(memoType))
      return sepError(c, 400, 'memo_type must be id, text, hash, return or none');
    const from = text(body.fields, 'from') ?? StrKey.encodeEd25519PublicKey(randomBytes(32));
    const payment: IncomingPayment = {
      id: `sim-${randomBytes(6).toString('hex')}`,
      transactionHash: randomBytes(32).toString('hex'),
      from,
      to: text(body.fields, 'to') ?? config.receivingAccount,
      asset: text(body.fields, 'asset') ?? usdc,
      amount,
      memoType,
      memo: memo ?? null,
      at: now(),
      source: 'simulated',
    };
    const record = desk.receive(payment);
    return c.json(record, 201);
  });
  routes.get('/payments', (c) => c.json({ payments: payments.list(limit(c.req.query('limit'))) }));
  routes.delete('/payments', (c) => {
    payments.clear();
    return c.body(null, 204);
  });

  routes.get('/callbacks', (c) => c.json({ callbacks: callbacks.list(limit(c.req.query('limit'))) }));
  routes.delete('/callbacks', (c) => {
    callbacks.clear();
    return c.body(null, 204);
  });

  return routes;
}
