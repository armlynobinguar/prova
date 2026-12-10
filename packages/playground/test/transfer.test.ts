import { describe, expect, it } from 'vitest';
import { login } from '../src/flow/auth.ts';
import { register } from '../src/flow/customers.ts';
import { discover } from '../src/flow/discover.ts';
import { quote } from '../src/flow/quote.ts';
import type { Options } from '../src/flow/session.ts';
import { openTransfer } from '../src/flow/transfer.ts';
import { anchorUnderTest } from './anchor.ts';

async function ready(options: Partial<Options> = {}) {
  const a = anchorUnderTest({ options });
  await discover(a.session, a.client);
  await login(a.session, a.client);
  await register(a.session, a.client, 'sender');
  await register(a.session, a.client, 'receiver');
  return a;
}

describe('openTransfer (SEP-31)', () => {
  it('opens a quoted transaction and keeps where to pay', async () => {
    const a = await ready();
    await quote(a.session, a.client);
    const result = await openTransfer(a.session, a.client);
    expect(result).toMatchObject({ ok: true, summary: /Pay 100 USDC .* id memo/ });
    expect(a.session.transfer).toMatchObject({ account: a.config.receivingAccount, memoType: 'id' });
    const post = a.client.exchanges.at(-1)!;
    expect(post.requestBody).toMatchObject({
      quote_id: a.session.quote!.id,
      destination_asset: 'iso4217:PHP',
    });
  });

  it('opens a USDC transaction without a quote', async () => {
    const a = await ready({ payout: 'usdc' });
    await quote(a.session, a.client);
    expect(await openTransfer(a.session, a.client)).toMatchObject({ ok: true });
    expect(a.client.exchanges.at(-1)!.requestBody).not.toHaveProperty('quote_id');
  });

  it('explains customer_info_needed', async () => {
    const a = await ready();
    await quote(a.session, a.client);
    a.session.receiverId = 'someone-else';
    expect(await openTransfer(a.session, a.client)).toMatchObject({
      ok: false,
      error: /customer_info_needed for sep31-receiver/,
    });
  });

  it('needs the customers and the quote first', async () => {
    const a = anchorUnderTest();
    await discover(a.session, a.client);
    await login(a.session, a.client);
    expect(await openTransfer(a.session, a.client)).toMatchObject({
      ok: false,
      error: /Register the sender/,
    });
    a.session.senderId = 'x';
    a.session.receiverId = 'y';
    expect(await openTransfer(a.session, a.client)).toMatchObject({ ok: false, error: 'Get a quote first' });
  });
});
