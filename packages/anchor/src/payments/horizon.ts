import type { IncomingPayment } from './incoming.ts';

/** The parts of a Horizon payment operation (with join=transactions) Prova reads. */
export interface HorizonPaymentRecord {
  id: string;
  paging_token: string;
  type: string;
  transaction_successful?: boolean;
  transaction_hash: string;
  created_at: string;
  from?: string;
  to?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  amount?: string;
  transaction?: { memo_type?: string; memo?: string };
}

const PAYMENT_TYPES = new Set(['payment', 'path_payment_strict_receive', 'path_payment_strict_send']);
const MEMO_TYPES = new Set(['none', 'id', 'text', 'hash', 'return']);

/**
 * Turns a Horizon operation into an incoming payment, or null when it isn't
 * one Prova can act on: failed, not a payment, or not into `account`. Path
 * payments count by what arrived, which is what `amount` and `asset_*` hold.
 */
export function fromHorizon(r: HorizonPaymentRecord, account: string): IncomingPayment | null {
  if (!PAYMENT_TYPES.has(r.type) || r.transaction_successful === false) return null;
  if (r.to !== account || r.from === undefined || r.amount === undefined) return null;
  const asset =
    r.asset_type === 'native'
      ? 'stellar:native'
      : r.asset_code && r.asset_issuer
        ? `stellar:${r.asset_code}:${r.asset_issuer}`
        : null;
  if (asset === null) return null;
  const memoType = r.transaction?.memo_type ?? 'none';
  return {
    id: r.id,
    transactionHash: r.transaction_hash,
    from: r.from,
    to: r.to,
    asset,
    amount: r.amount,
    memoType: (MEMO_TYPES.has(memoType) ? memoType : 'none') as IncomingPayment['memoType'],
    memo: memoType === 'none' ? null : (r.transaction?.memo ?? null),
    at: Date.parse(r.created_at),
    source: 'horizon',
  };
}

export type HorizonFetch = (url: string) => Promise<Response>;

/** One page of payments after `cursor`, oldest first, with the cursor to continue from. */
export async function fetchPayments(
  horizonUrl: string,
  account: string,
  cursor: string,
  fetch: HorizonFetch,
  limit = 200,
): Promise<{ payments: IncomingPayment[]; cursor: string }> {
  const url = `${horizonUrl}/accounts/${account}/payments?cursor=${encodeURIComponent(cursor)}&order=asc&limit=${limit}&join=transactions`;
  const res = await fetch(url);
  // A brand new receiving account has no history yet: nothing to read.
  if (res.status === 404) return { payments: [], cursor };
  if (!res.ok) throw new Error(`Horizon answered ${res.status} for ${url}`);
  const body = (await res.json()) as { _embedded?: { records?: HorizonPaymentRecord[] } };
  const records = body._embedded?.records ?? [];
  const payments = records
    .map((r) => fromHorizon(r, account))
    .filter((p): p is IncomingPayment => p !== null);
  return { payments, cursor: records.at(-1)?.paging_token ?? cursor };
}
