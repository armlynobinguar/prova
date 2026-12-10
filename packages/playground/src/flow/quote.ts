import type { RecordingClient } from './exchange.ts';
import { anchorError, done, failed, skipped, type StepResult } from './result.ts';
import type { Session } from './session.ts';
import { pathOf } from './toml.ts';

interface QuoteBody {
  id: string;
  expires_at: string;
  price: string;
  sell_amount: string;
  buy_amount: string;
  buy_asset: string;
  fee: { total: string; asset: string };
}

/** The Stellar USDC this anchor trades, read from SEP-38's GET /info. */
export async function usdcAsset(
  session: Session,
  client: RecordingClient,
  step: string,
): Promise<string | null> {
  if (!session.anchor) return null;
  const info = await client.call<{ assets?: { asset: string }[] }>(
    step,
    'GET',
    `${pathOf(session.anchor.quoteServer)}/info`,
  );
  return info.body.assets?.find((a) => a.asset.startsWith('stellar:USDC:'))?.asset ?? null;
}

/** SEP-38: a firm quote from USDC to the payout currency. Skipped when the receiver gets USDC as is. */
export async function quote(session: Session, client: RecordingClient): Promise<StepResult> {
  if (!session.anchor || !session.token) return failed('Log in first');
  const o = session.options;
  if (o.payout === 'usdc') {
    session.quote = null;
    return skipped('The receiver gets USDC as is, so no quote is needed');
  }
  const usdc = await usdcAsset(session, client, 'quote');
  if (!usdc) return failed('The anchor’s SEP-38 /info lists no Stellar USDC');

  const res = await client.call<QuoteBody>('quote', 'POST', `${pathOf(session.anchor.quoteServer)}/quote`, {
    token: session.token,
    body: {
      context: 'sep31',
      sell_asset: usdc,
      buy_asset: o.payout,
      sell_amount: o.amount,
      buy_delivery_method: o.deliveryMethod,
    },
  });
  if (!res.ok) return failed(anchorError(res.status, res.body));
  const q = res.body;
  session.quote = {
    id: q.id,
    expiresAt: q.expires_at,
    sellAmount: q.sell_amount,
    buyAmount: q.buy_amount,
    buyAsset: q.buy_asset,
    price: q.price,
    fee: q.fee.total,
  };
  const code = q.buy_asset.split(':').at(-1);
  return done(
    `${q.sell_amount} USDC buys ${q.buy_amount} ${code}, good until ${new Date(q.expires_at).toLocaleTimeString()}`,
  );
}
