import { describe, expect, it } from 'vitest';
import { moveTransfer, TRANSFER_NEXT } from '../src/transfer/flow.ts';
import { TRANSFER_FINAL, TRANSFER_STATUSES } from '../src/transfer/transaction.ts';
import { call } from './helpers.ts';
import { PERSON, transferSetup } from './transfer-helpers.ts';

describe('transfer flow', () => {
  it('knows every SEP-24 and SEP-6 status, and nothing follows a final one', () => {
    expect(Object.keys(TRANSFER_NEXT).sort()).toEqual([...TRANSFER_STATUSES].sort());
    for (const s of TRANSFER_FINAL) expect(TRANSFER_NEXT[s]).toEqual([]);
  });

  it('refuses a move backwards', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit');
    const tx = s.transfers.byId(body.id)!;
    expect(() => moveTransfer(tx, 'completed', s.now())).toThrow('cannot go from incomplete to completed');
  });
});

describe('TransferDesk', () => {
  it('checks amounts against the limits', async () => {
    const s = await transferSetup({ transfers: { minAmount: '5', maxAmount: '50' } });
    expect(s.transfers.amountProblem('10')).toBeNull();
    expect(s.transfers.amountProblem('4.9')).toBe('amount must be between 5 and 50');
    expect(s.transfers.amountProblem('50.0000001')).toBe('amount must be between 5 and 50');
    expect(s.transfers.amountProblem('abc')).toMatch(/positive number/);
  });

  it('checks the asset and whether it can move that way', async () => {
    const s = await transferSetup({ transfers: { depositDisabled: ['USDC'] } });
    expect(s.transfers.assetProblem(undefined, 'deposit')).toBe('asset_code is required');
    expect(s.transfers.assetProblem('EURC', 'withdrawal')).toMatch(/not supported/);
    expect(s.transfers.assetProblem('USDC', 'deposit')).toBe('USDC deposits are disabled');
    expect(s.transfers.assetProblem('USDC', 'withdrawal')).toBeNull();
  });

  it('takes the fixed fee off the amount', async () => {
    const s = await transferSetup({ transfers: { feeFixed: '1.5' } });
    const { body } = await s.interactive('withdraw', { amount: '100' });
    expect(await s.transaction('sep24', body.id)).toMatchObject({
      amount_in: '100',
      amount_fee: '1.5',
      amount_out: '98.5',
      fee_details: { total: '1.5' },
    });
  });

  it('settles a deposit through pending_anchor and pending_stellar after processing', async () => {
    const s = await transferSetup({ transfers: { processingSeconds: 30 } });
    const { body } = await s.interactive('deposit', { amount: '20' });
    await s.submit(s.tokenOf(body.url), { amount: '20', ...PERSON });
    const pending = await s.transaction('sep24', body.id);
    expect(pending).toMatchObject({ status: 'pending_anchor', status_eta: 30 });
    s.advance(30);
    const done = s.transfers.byId(body.id)!;
    expect(done.history.map((h) => h.status)).toEqual([
      'incomplete',
      'pending_user_transfer_start',
      'pending_anchor',
      'pending_stellar',
      'completed',
    ]);
    expect(done.stellarTransactionId).toMatch(/^[0-9a-f]{64}$/);
  });

  it('expires a withdrawal nobody pays', async () => {
    const s = await transferSetup({ transfers: { userTransferTtlSeconds: 600 } });
    const res = await s.sep6('withdraw?asset_code=USDC&funding_method=bank_account&amount=10');
    const { id } = (await res.json()) as { id: string };
    s.advance(600);
    expect(await s.transaction('sep6', id)).toMatchObject({
      status: 'expired',
      message: 'No withdrawal payment arrived in time',
    });
  });

  it('leaves the other payments to SEP-31', async () => {
    const s = await transferSetup();
    const res = await call(s.app, 'POST', '/_prova/payments', null, { memo: '42', amount: '1' });
    expect(await res.json()).toMatchObject({ outcome: 'unmatched', reason: 'No transaction has memo 42' });
  });

  it('sends on_change_callback a signed copy of every status', async () => {
    const s = await transferSetup();
    const { body } = await s.interactive('deposit', { on_change_callback: 'https://wallet.test/cb' });
    await s.submit(s.tokenOf(body.url), { amount: '20', ...PERSON });
    await s.transfers.flush();
    const statuses = s.sent.map(
      (x) => (JSON.parse(x.body) as { transaction: { status: string } }).transaction.status,
    );
    expect(statuses).toEqual([
      'pending_user_transfer_start',
      'pending_anchor',
      'pending_stellar',
      'completed',
    ]);
    expect(s.callbacks.list().every((r) => r.sep === 'SEP-24')).toBe(true);
  });
});
