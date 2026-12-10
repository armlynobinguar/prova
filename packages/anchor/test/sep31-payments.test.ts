import { describe, expect, it } from 'vitest';
import { verifyCallback } from '../src/callbacks/sign.ts';
import type { PaymentRecord } from '../src/payments/incoming.ts';
import type { TransactionView } from '../src/sep31/transaction.ts';
import { call, errorOf } from './helpers.ts';
import { config, sep31Setup } from './sep31-helpers.ts';

async function opened(o: Parameters<typeof sep31Setup>[0] = {}) {
  const s = await sep31Setup(o);
  const created = (await (
    await call(s.app, 'POST', '/sep31/transactions', s.token, {
      amount: '250.5',
      asset_code: 'USDC',
      sender_id: s.senderId,
      receiver_id: s.receiverId,
    })
  ).json()) as { id: string; stellar_memo: string };
  const status = async () =>
    (
      (await (await call(s.app, 'GET', `/sep31/transactions/${created.id}`, s.token)).json()) as {
        transaction: TransactionView;
      }
    ).transaction;
  const pay = async (o: Record<string, string> = {}) => {
    const res = await call(s.app, 'POST', '/_prova/payments', null, {
      memo: created.stellar_memo,
      amount: '250.5000000',
      ...o,
    });
    return { res, record: (await res.json()) as PaymentRecord };
  };
  return { ...s, ...created, status, pay };
}

describe('paying a SEP-31 transaction', () => {
  it('completes once the payment with the right memo and amount arrives', async () => {
    const { pay, status } = await opened();
    const { res, record } = await pay();
    expect(res.status).toBe(201);
    expect(record.outcome).toBe('matched');
    const tx = await status();
    expect(tx.status).toBe('completed');
    expect(tx.stellar_transaction_id).toBe(record.payment.transactionHash);
    expect(tx.external_transaction_id).toMatch(/^prova-payout-/);
    expect(tx.completed_at).toBe('2026-12-10T00:00:00.000Z');
  });

  it('waits in pending_receiver for the delivery time, counting down status_eta', async () => {
    const { pay, status, advance } = await opened({ sep31: { deliverySeconds: 120 } });
    await pay();
    expect(await status()).toMatchObject({ status: 'pending_receiver', status_eta: 120 });
    advance(90);
    expect(await status()).toMatchObject({ status: 'pending_receiver', status_eta: 30 });
    advance(30);
    expect((await status()).status).toBe('completed');
  });

  it('fails the transaction when the amount is wrong, and says why', async () => {
    const { pay, status } = await opened();
    const { record } = await pay({ amount: '250' });
    expect(record).toMatchObject({
      outcome: 'mismatched',
      reason: 'Paid 250, but the transaction expects 250.5',
    });
    expect(await status()).toMatchObject({
      status: 'error',
      status_message: 'Paid 250, but the transaction expects 250.5',
    });
  });

  it('leaves the transaction waiting when the memo is missing or unknown', async () => {
    const { app, pay, status } = await opened();
    const res = await call(app, 'POST', '/_prova/payments', null, { amount: '250.5' });
    expect(((await res.json()) as PaymentRecord).outcome).toBe('unmatched');
    expect((await pay({ memo: '1' })).record.outcome).toBe('unmatched');
    expect((await status()).status).toBe('pending_sender');
  });

  it('lists every payment Prova saw, matched or not', async () => {
    const { app, pay } = await opened();
    await pay({ memo: '1' });
    await pay();
    const { payments } = (await (await call(app, 'GET', '/_prova/payments', null)).json()) as {
      payments: PaymentRecord[];
    };
    expect(payments.map((p) => p.outcome)).toEqual(['matched', 'unmatched']);
  });

  it('refuses a simulated payment without an amount', async () => {
    const { app } = await opened();
    expect(await errorOf(await call(app, 'POST', '/_prova/payments', null, { memo: '1' }))).toMatch(
      /amount is required/,
    );
  });
});

describe('SEP-31 callbacks', () => {
  it('POSTs every status change to the callback URL, signed with the anchor key', async () => {
    const { app, token, id, pay, desk, sent } = await opened();
    const res = await call(app, 'PUT', `/sep31/transactions/${id}/callback`, token, {
      url: 'https://wallet.example/sep31',
    });
    expect(res.status).toBe(204);
    await pay();
    await desk.flush();

    const statuses = sent.map(
      (s) => (JSON.parse(s.body) as { transaction: TransactionView }).transaction.status,
    );
    expect(statuses).toEqual(['pending_sender', 'pending_receiver', 'completed']);
    const signingKey = (await (await call(app, 'GET', '/health', null)).json()) as { signingKey: string };
    for (const s of sent) {
      expect(
        verifyCallback(
          s.signature,
          signingKey.signingKey,
          s.url,
          s.body,
          Math.floor(Date.parse('2026-12-10T00:00:00Z') / 1000),
        ).ok,
      ).toBe(true);
    }

    const { callbacks } = (await (await call(app, 'GET', '/_prova/callbacks', null)).json()) as {
      callbacks: { event: string; responseStatus: number }[];
    };
    expect(callbacks.map((c) => c.event)).toEqual(['completed', 'pending_receiver', 'pending_sender']);
    expect(callbacks.every((c) => c.responseStatus === 200)).toBe(true);
  });

  it('refuses a missing or non-HTTP callback URL', async () => {
    const { app, token, id } = await opened();
    expect(await errorOf(await call(app, 'PUT', `/sep31/transactions/${id}/callback`, token, {}))).toBe(
      'url is required',
    );
    expect(
      await errorOf(await call(app, 'PUT', `/sep31/transactions/${id}/callback`, token, { url: 'ftp://x' })),
    ).toMatch(/http or https/);
    expect(
      await errorOf(await call(app, 'PUT', `/sep31/transactions/${id}/callback`, token, { url: 'nope' })),
    ).toMatch(/absolute URL/);
  });

  it('answers PATCH with a pointer to SEP-12', async () => {
    const { app, token, id } = await opened();
    expect(await errorOf(await call(app, 'PATCH', `/sep31/transactions/${id}`, token, {}))).toMatch(
      /deprecated/,
    );
  });
});

describe('/_prova/transactions', () => {
  it('shows every transaction with its history', async () => {
    const { app, pay } = await opened();
    await pay();
    const { transactions } = (await (await call(app, 'GET', '/_prova/transactions', null)).json()) as {
      transactions: { status: string; history: { status: string }[]; stellar_account_id: string }[];
    };
    expect(transactions).toHaveLength(1);
    expect(transactions[0]!.stellar_account_id).toBe(config.receivingAccount);
    expect(transactions[0]!.history.map((h) => h.status)).toEqual([
      'pending_sender',
      'pending_receiver',
      'completed',
    ]);
    expect((await call(app, 'DELETE', '/_prova/transactions', null)).status).toBe(204);
  });
});
