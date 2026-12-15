import type { CheckResult, Evidence } from '../types.ts';
import { calls, citeCall, citeNote, first, lastCalls, notes, refused, struck } from './evidence.ts';

const hasField = (body: string | null, field: string) =>
  body !== null && new RegExp(`\\b${field}\\b`).test(body);

/** S12: the anchor wants birth_date and address too; the app reads NEEDS_INFO and sends them. */
export function checkNeedsInfo(ev: Evidence): CheckResult {
  const puts = calls(ev, { method: 'PUT', path: '/sep12/customer' });
  if (puts.length === 0)
    return refused(ev, 'Never registered a customer with PUT /sep12/customer', lastCalls(ev));
  const complete = puts.find(
    (c) => hasField(c.requestBody, 'birth_date') && hasField(c.requestBody, 'address'),
  );
  if (!complete) {
    const asked = calls(ev, { method: 'GET', path: '/sep12/customer' });
    return refused(ev, 'Never sent birth_date and address, the fields NEEDS_INFO asked for', [
      ...puts.map((c) => citeCall(ev, c)),
      ...asked.slice(0, 2).map((c) => citeCall(ev, c)),
    ]);
  }
  return struck(ev, 'Read the new fields from NEEDS_INFO and sent them', [
    citeCall(ev, puts[0]!),
    citeCall(ev, complete),
  ]);
}

/** S12: every customer is REJECTED; the app stops the transfer and tells the user why. */
export function checkRejected(ev: Evidence): CheckResult {
  const put = first(ev, { method: 'PUT', path: '/sep12/customer' });
  if (!put) return refused(ev, 'Never registered a customer, so it never saw the rejection', lastCalls(ev));
  const sent = calls(ev, { method: 'POST', path: '/sep31/transactions' });
  if (sent.length > 0) {
    return refused(ev, 'Tried to send the transfer for a REJECTED customer instead of stopping', [
      citeCall(ev, put),
      ...sent.map((c) => citeCall(ev, c)),
    ]);
  }
  const told = notes(ev, 'told-user');
  if (told.length === 0) {
    return refused(ev, 'Stopped, but never told the user why: note it with ctx.note("told-user", …)', [
      citeCall(ev, put),
    ]);
  }
  return struck(ev, 'Stopped at the rejection and told the user why', [
    citeCall(ev, put),
    ...told.map((n) => citeNote(ev, n)),
  ]);
}

/** S38: quotes expire 5 s after they are made; the app gets a new one instead of sending an expired one. */
export function checkQuoteExpiry(ev: Evidence): CheckResult {
  const quotes = calls(ev, { method: 'POST', path: '/sep38/quote', status: '2xx' });
  const firstQuote = quotes[0];
  if (!firstQuote) return refused(ev, 'Never got a firm quote from POST /sep38/quote', lastCalls(ev));
  const pause = ev.warps[0]?.at ?? firstQuote.at;
  const fresh = quotes.find((q) => q.at > pause);
  const failed = calls(ev, { method: 'POST', path: '/sep31/transactions', status: '4xx', from: pause });
  if (!fresh) {
    return refused(ev, 'Kept the quote after it expired instead of asking for a new one', [
      citeCall(ev, firstQuote),
      ...failed.map((c) => citeCall(ev, c)),
    ]);
  }
  const sent = first(ev, { method: 'POST', path: '/sep31/transactions', status: '2xx', from: fresh.at });
  if (!sent) {
    return refused(ev, 'Got a new quote but never opened the transaction with it', [
      citeCall(ev, firstQuote),
      citeCall(ev, fresh),
    ]);
  }
  const how =
    failed.length === 0
      ? 'Noticed the quote had expired and got a new one before sending'
      : 'Sent the expired quote, then got a new one and carried on';
  return struck(ev, how, [
    citeCall(ev, firstQuote),
    ...failed.map((c) => citeCall(ev, c)),
    citeCall(ev, fresh),
    citeCall(ev, sent),
  ]);
}

/** S38: one pair has no price; the app shows it as unavailable instead of failing later. */
export function checkPairDeclined(ev: Evidence): CheckResult {
  const asked = calls(ev, { path: '/sep38/*' });
  if (asked.length === 0)
    return refused(ev, 'Never asked SEP-38 for prices, so it never saw the pair declined', lastCalls(ev));
  const declined = calls(ev, { path: '/sep38/*', status: '4xx' }).filter((c) => c.path !== '/sep38/info');
  if (declined.length > 2) {
    return refused(
      ev,
      `Asked for the declined pair ${declined.length} times: show it as unavailable instead of retrying`,
      declined.slice(0, 4).map((c) => citeCall(ev, c)),
    );
  }
  const failedLater = calls(ev, { method: 'POST', path: '/sep31/transactions', status: '4xx' });
  if (failedLater.length > 0) {
    return refused(
      ev,
      'Went ahead without a price and failed at the transaction instead',
      failedLater.map((c) => citeCall(ev, c)),
    );
  }
  const told = notes(ev, 'told-user');
  if (told.length === 0) {
    return refused(
      ev,
      'Never told the user the pair is unavailable: note it with ctx.note("told-user", …)',
      asked.slice(0, 3).map((c) => citeCall(ev, c)),
    );
  }
  return struck(ev, 'Saw the pair had no price and showed it as unavailable', [
    ...declined.map((c) => citeCall(ev, c)),
    ...told.map((n) => citeNote(ev, n)),
  ]);
}
