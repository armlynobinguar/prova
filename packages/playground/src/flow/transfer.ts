import type { RecordingClient } from './exchange.ts';
import { anchorError, done, failed, type StepResult } from './result.ts';
import type { Session } from './session.ts';
import { pathOf } from './toml.ts';

/** SEP-31: opens the transaction and keeps the account and memo the payment must use. */
export async function openTransfer(session: Session, client: RecordingClient): Promise<StepResult> {
  if (!session.anchor || !session.token) return failed('Log in first');
  if (!session.senderId || !session.receiverId) return failed('Register the sender and receiver first');
  const o = session.options;
  if (o.payout !== 'usdc' && !session.quote) return failed('Get a quote first');

  const body: Record<string, string> = {
    amount: o.amount,
    asset_code: 'USDC',
    sender_id: session.senderId,
    receiver_id: session.receiverId,
  };
  if (session.quote) {
    body.quote_id = session.quote.id;
    body.destination_asset = session.quote.buyAsset;
  }
  const res = await client.call<{
    id?: string;
    stellar_account_id?: string;
    stellar_memo_type?: string;
    stellar_memo?: string;
    error?: string;
    type?: string;
  }>('transfer', 'POST', `${pathOf(session.anchor.directPaymentServer)}/transactions`, {
    token: session.token,
    body,
  });

  if (res.body.error === 'customer_info_needed') {
    return failed(
      `customer_info_needed for ${res.body.type}`,
      'Register that customer over SEP-12 until it is ACCEPTED.',
    );
  }
  const b = res.body;
  if (!res.ok || !b.id || !b.stellar_account_id || !b.stellar_memo)
    return failed(anchorError(res.status, res.body));
  session.transfer = {
    id: b.id,
    account: b.stellar_account_id,
    memoType: b.stellar_memo_type ?? 'id',
    memo: b.stellar_memo,
  };
  session.statuses = ['pending_sender'];
  return done(
    `Pay ${o.amount} USDC to ${b.stellar_account_id.slice(0, 6)}… with ${b.stellar_memo_type} memo ${b.stellar_memo}`,
  );
}
