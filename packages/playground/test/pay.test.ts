import { describe, expect, it } from 'vitest';
import { login } from '../src/flow/auth.ts';
import { register } from '../src/flow/customers.ts';
import { discover } from '../src/flow/discover.ts';
import { pay, paymentAmount } from '../src/flow/pay.ts';
import { quote } from '../src/flow/quote.ts';
import type { Options } from '../src/flow/session.ts';
import { openTransfer } from '../src/flow/transfer.ts';
import { isAmount, parseUnits } from '../src/flow/units.ts';
import { anchorUnderTest } from './anchor.ts';

async function opened(options: Partial<Options> = {}) {
  const a = anchorUnderTest({ options });
  await discover(a.session, a.client);
  await login(a.session, a.client);
  await register(a.session, a.client, 'sender');
  await register(a.session, a.client, 'receiver');
  await quote(a.session, a.client);
  await openTransfer(a.session, a.client);
  return a;
}

describe('pay', () => {
  it('pays the exact amount with the memo, and the anchor matches it', async () => {
    const a = await opened();
    expect(await pay(a.session, a.client)).toMatchObject({ ok: true, summary: /matched by memo/ });
    expect(a.client.exchanges.at(-1)!.requestBody).toMatchObject({
      amount: '100',
      memo: a.session.transfer!.memo,
    });
  });

  it('shows the anchor refusing a short payment', async () => {
    const a = await opened({ payment: 'short' });
    expect(await pay(a.session, a.client)).toMatchObject({ ok: false, error: /Paid 99.9999999/ });
  });

  it('shows a payment without a memo going unmatched', async () => {
    const a = await opened({ payment: 'no-memo' });
    expect(await pay(a.session, a.client)).toMatchObject({ ok: false, error: /no memo/ });
  });

  it('needs a transaction first', async () => {
    const a = anchorUnderTest();
    expect(await pay(a.session, a.client)).toMatchObject({ ok: false, error: /Open the transaction first/ });
  });
});

describe('amounts', () => {
  it('shorts by one stroop only when asked', () => {
    expect(paymentAmount('100', 'exact')).toBe('100');
    expect(paymentAmount('100', 'short')).toBe('99.9999999');
    expect(paymentAmount('0.5', 'short')).toBe('0.4999999');
  });

  it('reads stroops', () => {
    expect(parseUnits('1.5')).toBe(15_000_000n);
    expect(parseUnits('1.12345678')).toBeNull();
    expect(isAmount('0')).toBe(false);
    expect(isAmount('abc')).toBe(false);
    expect(isAmount('0.0000001')).toBe(true);
  });
});
