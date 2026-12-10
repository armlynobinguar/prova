import { describe, expect, it } from 'vitest';
import type { QuoteBody } from '../src/sep38/quotes.ts';
import type { TransactionView } from '../src/sep31/transaction.ts';
import { call, errorOf } from './helpers.ts';
import { sep31Setup, USDC } from './sep31-helpers.ts';

async function quoted(sellAmount = '100') {
  const s = await sep31Setup();
  const quote = (await (
    await call(s.app, 'POST', '/sep38/quote', s.token, {
      context: 'sep31',
      sell_asset: USDC,
      buy_asset: 'iso4217:PHP',
      sell_amount: sellAmount,
      buy_delivery_method: 'bank_account',
    })
  ).json()) as QuoteBody;
  const post = (o: Record<string, string> = {}) =>
    call(s.app, 'POST', '/sep31/transactions', s.token, {
      amount: '100',
      asset_code: 'USDC',
      sender_id: s.senderId,
      receiver_id: s.receiverId,
      quote_id: quote.id,
      ...o,
    });
  return { ...s, quote, post };
}

describe('SEP-31 with SEP-38 quotes', () => {
  it('pays out the quoted asset and amount, with the quote’s fee', async () => {
    const { app, token, quote, post } = await quoted();
    const res = await post({ destination_asset: 'iso4217:PHP' });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { transaction } = (await (await call(app, 'GET', `/sep31/transactions/${id}`, token)).json()) as {
      transaction: TransactionView;
    };
    expect(transaction).toMatchObject({
      quote_id: quote.id,
      amount_in: '100',
      amount_out: quote.buy_amount,
      amount_out_asset: 'iso4217:PHP',
      fee_details: quote.fee,
    });
  });

  it('refuses an amount or destination that differs from the quote', async () => {
    const { post } = await quoted();
    expect(await errorOf(await post({ amount: '99' }))).toMatch(/does not match quote .*sell_amount of 100/);
    expect(await errorOf(await post({ destination_asset: 'iso4217:MXN' }))).toMatch(
      /does not match .*buy_asset iso4217:PHP/,
    );
  });

  it('refuses an expired quote, and one that belongs to someone else', async () => {
    const { post, advance } = await quoted();
    advance(301);
    expect(await errorOf(await post())).toMatch(/expired at/);
    const res = await post({ quote_id: 'not-a-quote' });
    expect(res.status).toBe(404);
  });

  it('expires the transaction if the payment misses the quote', async () => {
    const { app, token, post, advance } = await quoted();
    const { id } = (await (await post()).json()) as { id: string };
    advance(300);
    const { transaction } = (await (await call(app, 'GET', `/sep31/transactions/${id}`, token)).json()) as {
      transaction: TransactionView;
    };
    expect(transaction.status).toBe('expired');
    expect(transaction.status_message).toMatch(/expired/);
  });
});
