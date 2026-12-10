import { describe, expect, it } from 'vitest';
import { login } from '../src/flow/auth.ts';
import { discover } from '../src/flow/discover.ts';
import { quote } from '../src/flow/quote.ts';
import type { Options } from '../src/flow/session.ts';
import { anchorUnderTest } from './anchor.ts';

async function loggedIn(options: Partial<Options> = {}) {
  const a = anchorUnderTest({ options });
  await discover(a.session, a.client);
  await login(a.session, a.client);
  return a;
}

describe('quote (SEP-38)', () => {
  it('gets a firm quote from USDC to pesos', async () => {
    const { client, session } = await loggedIn();
    const result = await quote(session, client);
    expect(result).toMatchObject({ ok: true, summary: /100 USDC buys .* PHP/ });
    expect(session.quote).toMatchObject({ sellAmount: '100', buyAsset: 'iso4217:PHP' });
    expect(Number(session.quote!.buyAmount)).toBeGreaterThan(5000);
  });

  it('follows the chosen currency and delivery method', async () => {
    const { client, session } = await loggedIn({
      payout: 'iso4217:MXN',
      deliveryMethod: 'cash_pickup',
      amount: '20',
    });
    await quote(session, client);
    const post = client.exchanges.find((e) => e.method === 'POST' && e.path.endsWith('/quote'))!;
    expect(post.requestBody).toMatchObject({
      buy_asset: 'iso4217:MXN',
      buy_delivery_method: 'cash_pickup',
      sell_amount: '20',
    });
  });

  it('skips the quote when the receiver takes USDC', async () => {
    const { client, session } = await loggedIn({ payout: 'usdc' });
    expect(await quote(session, client)).toMatchObject({ ok: true, skipped: true });
    expect(session.quote).toBeNull();
  });

  it('shows the anchor’s refusal', async () => {
    const { client, session } = await loggedIn({ amount: '-5' });
    expect(await quote(session, client)).toMatchObject({ ok: false, error: /sell_amount/ });
  });
});
