import { parseUnits } from '@prova/playground/units';
import { checkPolling } from './general.ts';
import { FINAL_STATUSES, type Known } from './known.ts';
import { field, lastSegment, str } from './read.ts';
import { check, type Check, type Checker } from './types.ts';

/** Whether two amounts are equal as Stellar counts them, so "100" is "100.0000000". */
export function sameAmount(a: string, b: string): boolean {
  const units = parseUnits(a);
  return units !== null && units === parseUnits(b);
}

function checkParties(body: unknown, known: Known): Check[] {
  const parties = ['sender_id', 'receiver_id'].map((key) => ({ key, id: str(body, key) }));
  const missing = parties.filter((p) => !p.id).map((p) => p.key);
  if (missing.length > 0)
    return [check('parties', false, `${missing.join(' and ')} missing: use SEP-12 ids`, 'SEP-31')];
  const out: Check[] = [];
  for (const { key, id } of parties) {
    const status = known.customers.get(id!)?.status;
    if (status === 'REJECTED' || status === 'NEEDS_INFO')
      out.push(check(key, false, `${key} is ${status}: only ACCEPTED customers can take part`, 'SEP-31'));
  }
  if (out.length > 0) return out;
  return [
    parties.every((p) => known.customers.has(p.id!))
      ? check('parties', true, 'sender_id and receiver_id from SEP-12', 'SEP-31')
      : check('parties', null, 'sender_id or receiver_id wasn’t registered in this tab', 'SEP-31'),
  ];
}

function checkQuoteUse(body: unknown, at: number, known: Known): Check[] {
  const id = str(body, 'quote_id');
  if (!id) return [];
  const quote = known.quotes.get(id);
  if (!quote) return [check('quote', null, 'quote_id wasn’t requested in this tab', 'SEP-38')];
  const out: Check[] = [];
  if (quote.usedBy)
    out.push(check('quote-once', false, 'quote_id was already spent on a transaction', 'SEP-38'));
  if (quote.expiresAt !== null)
    out.push(
      at < quote.expiresAt
        ? check('quote', true, 'quote_id used before expires_at', 'SEP-38')
        : check('quote', false, 'quote_id had expired: ask for a new quote first', 'SEP-38'),
    );
  const amount = str(body, 'amount');
  if (amount && quote.sellAmount && !sameAmount(amount, quote.sellAmount))
    out.push(
      check('quote-amount', false, `amount is ${amount}, but the quote sells ${quote.sellAmount}`, 'SEP-38'),
    );
  return out;
}

/** POST /transactions: a positive amount, accepted customers and a live quote. */
export const checkOpen: Checker = (call, known) => {
  if (call.method !== 'POST') return [];
  const body = call.requestBody;
  const out: Check[] = [];
  if (!parseUnits(str(body, 'amount') ?? ''))
    out.push(check('amount', false, 'amount must be positive, with at most 7 decimals', 'SEP-31'));
  if (!str(body, 'asset_code')) out.push(check('asset', false, 'asset_code is missing', 'SEP-31'));
  return [...out, ...checkParties(body, known), ...checkQuoteUse(body, call.at, known)];
};

/** GET /transactions/:id: polled calmly, and not once the status is final. */
export const checkStatus: Checker = (call, known) => {
  if (call.method !== 'GET') return [];
  const before = known.transactions.get(lastSegment(call.url))?.status;
  if (before && FINAL_STATUSES.includes(before))
    return [check('final', false, `status = ${before} is final, but polling continued`, 'SEP-31')];
  const out = checkPolling(call, known);
  const tx = field(call.responseBody, 'transaction');
  const status = str(tx, 'status');
  const message = str(tx, 'status_message');
  if (status) {
    const text = `status = ${status}${message ? `: ${message}` : ''}`;
    out.push(check('status', status === 'completed' ? true : null, text, 'SEP-31'));
  }
  return out;
};

/** PUT /transactions/:id/callback: somewhere the anchor can reach. */
export const checkCallback: Checker = (call) => {
  const url = str(call.requestBody, 'url');
  const valid = url !== undefined && URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);
  return [
    valid
      ? check('callback', true, 'url is absolute', 'SEP-31')
      : check('callback', false, 'url must be an absolute http(s) address', 'SEP-31'),
  ];
};
