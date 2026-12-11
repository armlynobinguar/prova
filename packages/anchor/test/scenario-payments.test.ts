import { describe, expect, it } from 'vitest';
import type { TransactionView } from '../src/sep31/transaction.ts';
import { call, errorOf } from './helpers.ts';
import { sep31Setup } from './sep31-helpers.ts';

async function running(id: string) {
  const s = await sep31Setup();
  const started = await call(s.app, 'POST', `/_prova/scenarios/${id}/start`, null);
  expect(started.status).toBe(201);
  const send = () =>
    call(s.app, 'POST', '/sep31/transactions', s.token, {
      amount: '250.5',
      asset_code: 'USDC',
      sender_id: s.senderId,
      receiver_id: s.receiverId,
    });
  const open = async () => (await (await send()).json()) as { id: string; stellar_memo: string };
  const pay = (memo: string, amount = '250.5000000') =>
    call(s.app, 'POST', '/_prova/payments', null, { memo, amount });
  const status = async (id: string) =>
    (
      (await (await call(s.app, 'GET', `/sep31/transactions/${id}`, s.token)).json()) as {
        transaction: TransactionView;
      }
    ).transaction;
  return { ...s, send, open, pay, status };
}

describe('payment scenarios on a live anchor', () => {
  it('happy path: the transfer completes', async () => {
    const { open, pay, status } = await running('sep31.happy-path');
    const tx = await open();
    await pay(tx.stellar_memo);
    expect((await status(tx.id)).status).toBe('completed');
  });

  it('refund: once paid, the payout fails and the payment is refunded', async () => {
    const { app, open, pay, status } = await running('sep31.refund');
    const tx = await open();
    await pay(tx.stellar_memo);
    expect(await status(tx.id)).toMatchObject({
      status: 'refunded',
      status_message: 'The receiver’s bank rejected the payout; the payment was refunded',
    });
    const { steps } = (await (await app.request('/_prova/scenarios/log')).json()) as {
      steps: { step: string; trigger: string }[];
    };
    expect(steps).toMatchObject([
      { step: 'Refund once paid', trigger: 'when a transaction is pending_receiver' },
    ]);
  });

  it('duplicate callback: every status arrives twice', async () => {
    const { app, token, open, pay, desk, sent } = await running('sep31.duplicate-callback');
    const tx = await open();
    await call(app, 'PUT', `/sep31/transactions/${tx.id}/callback`, token, { url: 'https://wallet.test/cb' });
    await pay(tx.stellar_memo);
    await desk.flush();
    const completed = sent.filter((s) => s.body.includes('"status":"completed"'));
    expect(completed).toHaveLength(2);
  });

  it('memo mismatch: a payment with another memo is not matched', async () => {
    const { open, pay, status } = await running('sep31.memo-mismatch');
    const tx = await open();
    const res = await pay('999999');
    expect(((await res.json()) as { outcome: string }).outcome).toBe('unmatched');
    expect((await status(tx.id)).status).toBe('pending_sender');
  });

  it('anchor 5xx: the first transaction POST and everything after it fails for 30 s', async () => {
    const { app, send, advance } = await running('sep31.anchor-5xx');
    expect((await app.request('/sep31/info')).status).toBe(200);
    const first = await send();
    expect(first.status).toBe(503);
    expect(first.headers.get('retry-after')).toBe('30');
    expect(await errorOf(first)).toContain('down for now');
    advance(29);
    expect((await app.request('/sep31/info')).status).toBe(503);
    expect((await app.request('/sep38/info')).status).toBe(200);
    advance(1);
    expect((await send()).status).toBe(201);
  });

  it('stopping the scenario ends the outage straight away', async () => {
    const { app, send } = await running('sep31.anchor-5xx');
    await send();
    await call(app, 'DELETE', '/_prova/scenarios/active', null);
    expect((await send()).status).toBe(201);
  });
});
