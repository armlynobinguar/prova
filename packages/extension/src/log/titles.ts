import type { SepCall } from '@prova/checks/call';
import type { Route } from '@prova/checks/sep';

const TITLES: Record<Route, string | Record<string, string>> = {
  toml: 'Discovery',
  auth: { GET: 'Challenge requested', POST: 'Challenge signed' },
  customer: { GET: 'Customer status read', PUT: 'Customer details sent', DELETE: 'Customer deleted' },
  'customer/callback': 'Customer callback registered',
  'customer/verification': 'Customer field verified',
  info: 'Anchor info read',
  prices: 'Prices read',
  price: 'Price read',
  quote: { POST: 'Firm quote', GET: 'Quote read' },
  transactions: { POST: 'Transaction created', GET: 'Transactions listed' },
  transaction: { GET: 'Status read', PATCH: 'Transaction updated' },
  'transaction/callback': 'Status callback registered',
  payment: 'Stellar payment from your app',
  interactive: 'Interactive flow started',
  'interactive/page': { GET: 'Interactive page opened', POST: 'Interactive page sent' },
  deposit: 'Deposit requested',
  withdraw: 'Withdrawal requested',
  other: 'Other call',
};

/** What a call was, in words. Refused and unanswered calls say so instead of claiming it happened. */
export function titleOf(call: SepCall, polledPastFinal: boolean): string {
  if (polledPastFinal) return 'Polling after a final status';
  const entry = TITLES[call.route];
  const title = typeof entry === 'string' ? entry : (entry[call.method] ?? 'Other call');
  if (call.status === 0) return `${title}: no answer`;
  return call.status >= 400 ? `${title}: refused` : title;
}
