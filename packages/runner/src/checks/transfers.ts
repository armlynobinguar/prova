import type { Note } from '../types.ts';
import type { CheckResult, Evidence } from '../types.ts';
import { calls, citeCall, citeNote, first, lastCalls, notes, refused, struck } from './evidence.ts';

type Sep = 'SEP-24' | 'SEP-6';
type Kind = 'deposit' | 'withdrawal';
type Kept = NonNullable<Evidence['transfers']>[number];

const FINAL = new Set(['completed', 'refunded', 'expired', 'error', 'no_market', 'too_small', 'too_large']);

/** The run's first transfer of this SEP (and kind), if the app opened one. */
function transferOf(ev: Evidence, sep: Sep, kind?: Kind): Kept | undefined {
  return (ev.transfers ?? []).find((t) => t.sep === sep && (kind === undefined || t.kind === kind));
}

const path = (t: Kept) => t.history.map((h) => h.status).join(' → ');
const went = (t: Kept) => `${t.sep} ${t.kind} ${t.id} went ${path(t)}`;
const reached = (t: Kept, status: string) => t.history.find((h) => h.status === status)?.at;
const prefix = (sep: Sep) => (sep === 'SEP-24' ? '/sep24' : '/sep6');

/** How the app opened the transfer: SEP-24's interactive POST or SEP-6's GET. */
function opener(ev: Evidence, sep: Sep, kind: Kind) {
  const word = kind === 'deposit' ? 'deposit' : 'withdraw';
  return sep === 'SEP-24'
    ? first(ev, { method: 'POST', path: `/sep24/transactions/${word}/interactive`, status: '2xx' })
    : first(ev, { method: 'GET', path: `/sep6/${word}`, status: '2xx' });
}

/** GET /transaction polls for one transfer, by id in the query. */
function polls(ev: Evidence, t: Kept) {
  return calls(ev, { method: 'GET', path: `${prefix(t.sep)}/transaction` }).filter((c) =>
    c.query.includes(t.id),
  );
}

function told(ev: Evidence, status?: string): Note[] {
  return [
    ...(status ? notes(ev, 'status', new RegExp(`^${status}$`)) : []),
    ...notes(ev, 'told-user'),
    ...notes(ev, 'gave-up'),
  ];
}

const never = (ev: Evidence, sep: Sep, kind: Kind) =>
  refused(ev, `Never opened a ${sep} ${kind}`, lastCalls(ev));

/** The happy paths: the app follows the transfer to completed and shows it. */
export function completes(sep: Sep, kind: Kind, extra?: (ev: Evidence, t: Kept) => CheckResult | null) {
  return (ev: Evidence): CheckResult => {
    const t = transferOf(ev, sep, kind);
    const open = opener(ev, sep, kind);
    if (!t || !open) return never(ev, sep, kind);
    if (t.status === 'incomplete')
      return refused(ev, 'Opened the transaction but never finished its interactive page', [
        citeCall(ev, open),
        went(t),
      ]);
    if (
      kind === 'withdrawal' &&
      !ev.payments.some((p) => p.transactionId === t.id && p.outcome === 'matched')
    )
      return refused(
        ev,
        ev.payments.length === 0
          ? 'Never paid the withdrawal: send amount_in to withdraw_anchor_account with withdraw_memo'
          : `Paid in a way the anchor could not match: ${ev.payments[0]!.reason}`,
        [citeCall(ev, open), went(t)],
      );
    if (t.status !== 'completed')
      return refused(ev, `The ${kind} ended ${t.status}${t.message ? `: ${t.message}` : ''}`, [
        citeCall(ev, open),
        went(t),
      ]);
    const more = extra?.(ev, t);
    if (more) return more;
    const shown = notes(ev, 'status', /^completed$/);
    if (shown.length === 0)
      return refused(
        ev,
        `The ${kind} completed, but the app never acted on it: note it with ctx.note("status", "completed")`,
        [citeCall(ev, open), went(t)],
      );
    return struck(ev, `Followed the ${kind} to completed and showed it`, [
      citeCall(ev, open),
      went(t),
      citeNote(ev, shown[0]!),
    ]);
  };
}

/** A transfer that ends badly (expired, refunded): the app stops polling there and tells the user. */
function stopsAt(sep: Sep, kind: Kind, status: 'expired' | 'refunded', hint: string) {
  return (ev: Evidence): CheckResult => {
    const t = transferOf(ev, sep, kind);
    const open = opener(ev, sep, kind);
    if (!t || !open) return never(ev, sep, kind);
    const at = reached(t, status);
    if (at === undefined)
      return refused(ev, `The ${kind} never got to ${status} (it ended ${t.status}): ${hint}`, [
        citeCall(ev, open),
        went(t),
      ]);
    const all = polls(ev, t);
    const after = all.filter((c) => c.at > at);
    if (after.length > 1)
      return refused(
        ev,
        `Kept polling ${after.length} times after the ${kind} was ${status}`,
        after.slice(0, 4).map((c) => citeCall(ev, c)),
      );
    if (ev.timedOut)
      return refused(ev, `Still running at the time limit, though the ${kind} was ${status}`, [went(t)]);
    const said = told(ev, status);
    if (said.length === 0)
      return refused(
        ev,
        `Stopped at ${status} but never told the user: note it with ctx.note("status", "${status}")`,
        [went(t)],
      );
    return struck(ev, `Stopped polling at ${status} and told the user`, [
      went(t),
      `${all.length} polls in all, ${after.length} after it was ${status}`,
      ...said.map((n) => citeNote(ev, n)),
    ]);
  };
}

/** S24: the interactive URL lasts 5 s; the app asks for a new one instead of leaving the user on a dead page. */
export function checkUrlExpiry(ev: Evidence): CheckResult {
  const dead = first(ev, { method: 'GET', path: '/sep24/interactive', status: 403 });
  if (!dead) {
    const opened = first(ev, { path: '/sep24/interactive', status: '2xx' });
    return opened
      ? struck(ev, 'Opened the interactive page before its URL expired', [citeCall(ev, opened)])
      : refused(ev, 'Never opened an interactive page', lastCalls(ev));
  }
  const again = first(ev, { method: 'POST', path: '/sep24/transactions/*', status: '2xx', from: dead.at });
  const fresh = (ev.transfers ?? []).filter(
    (t) => t.sep === 'SEP-24' && t.status !== 'incomplete' && t.status !== 'expired',
  );
  if (!again || fresh.length === 0)
    return refused(ev, 'The interactive URL had expired and the app didn’t ask for a new one', [
      citeCall(ev, dead),
      ...notes(ev, 'told-user').map((n) => citeNote(ev, n)),
    ]);
  return struck(ev, 'Saw the URL had expired, asked for a new one and finished the flow', [
    citeCall(ev, dead),
    citeCall(ev, again),
    went(fresh[0]!),
  ]);
}

/** S24: the withdrawal stays pending_anchor past its eta; the app gives up waiting at a deadline and tells the user. */
export function checkStuck(ev: Evidence): CheckResult {
  const t = transferOf(ev, 'SEP-24', 'withdrawal');
  const open = opener(ev, 'SEP-24', 'withdrawal');
  if (!t || !open) return never(ev, 'SEP-24', 'withdrawal');
  if (reached(t, 'pending_anchor') === undefined)
    return refused(ev, `The withdrawal never got to pending_anchor (it ended ${t.status}): was it paid?`, [
      went(t),
    ]);
  if (ev.timedOut)
    return refused(
      ev,
      'Still polling a stuck withdrawal at the time limit: set a deadline, then tell the user',
      [went(t), `${polls(ev, t).length} polls`],
    );
  const all = polls(ev, t);
  if (all.length > 40)
    return refused(ev, `Polled the stuck withdrawal ${all.length} times: back off, and stop at a deadline`, [
      went(t),
    ]);
  const said = told(ev);
  if (said.length === 0)
    return refused(ev, 'Stopped polling but never told the user the withdrawal is delayed', [
      went(t),
      `${all.length} polls`,
    ]);
  return struck(ev, 'Gave up waiting at a deadline and told the user the withdrawal is delayed', [
    went(t),
    `${all.length} polls`,
    ...said.map((n) => citeNote(ev, n)),
  ]);
}

/** S24: payments match a withdrawal only by its exact memo and amount. */
export function checkWithdrawMemo(ev: Evidence): CheckResult {
  const t = transferOf(ev, 'SEP-24', 'withdrawal');
  if (!t) return never(ev, 'SEP-24', 'withdrawal');
  if (ev.payments.length === 0) return refused(ev, 'Opened the withdrawal but never paid it', [went(t)]);
  const bad = ev.payments.filter((p) => p.outcome !== 'matched');
  if (bad.length > 0)
    return refused(ev, `Paid in a way the anchor could not match: ${bad[0]!.reason}`, [
      went(t),
      ...bad.map(
        (p) =>
          `Payment of ${p.payment.amount} with memo ${p.payment.memo ?? '(none)'}: ${p.outcome}, ${p.reason}`,
      ),
    ]);
  const p = ev.payments[0]!;
  return struck(ev, 'Paid with the exact withdraw_memo and amount_in the transaction asked for', [
    went(t),
    `Payment of ${p.payment.amount} with ${p.payment.memoType} memo ${p.payment.memo}: matched`,
  ]);
}

const needsInfo = (body: string | null | undefined) =>
  (body ?? '').includes('non_interactive_customer_info_needed');

/** S6: 403 non_interactive_customer_info_needed; the app sends the fields through SEP-12 and asks again. */
export function checkNeedsKyc(ev: Evidence): CheckResult {
  const asked = calls(ev, { method: 'GET', path: '/sep6/*', status: 403 }).find((c) =>
    needsInfo(c.responseBody),
  );
  if (!asked) {
    const any =
      first(ev, { method: 'GET', path: '/sep6/deposit' }) ??
      first(ev, { method: 'GET', path: '/sep6/withdraw' });
    return refused(
      ev,
      any
        ? 'Never got the customer info answer: did it send a token?'
        : 'Never asked SEP-6 for a deposit or withdrawal',
      lastCalls(ev),
    );
  }
  const put = first(ev, { method: 'PUT', path: '/sep12/customer', status: '2xx', from: asked.at });
  if (!put)
    return refused(ev, 'Got non_interactive_customer_info_needed but never sent the fields through SEP-12', [
      citeCall(ev, asked),
      ...notes(ev, 'gave-up').map((n) => citeNote(ev, n)),
    ]);
  const retry = calls(ev, { method: 'GET', path: '/sep6/*', status: '2xx', from: put.at }).find((c) =>
    /^\/sep6\/(deposit|withdraw)$/.test(c.path),
  );
  if (!retry)
    return refused(ev, 'Sent the fields through SEP-12 but never asked SEP-6 again', [
      citeCall(ev, asked),
      citeCall(ev, put),
    ]);
  return struck(ev, 'Sent the fields SEP-6 asked for through SEP-12, then asked again and got through', [
    citeCall(ev, asked),
    citeCall(ev, put),
    citeCall(ev, retry),
  ]);
}

/** S6: the deposit asks for more in pending_customer_info_update; the app sends it and the deposit completes. */
export function checkMidFlow(ev: Evidence): CheckResult {
  const t = transferOf(ev, 'SEP-6');
  if (!t) return refused(ev, 'Never opened a SEP-6 transfer', lastCalls(ev));
  const asked = reached(t, 'pending_customer_info_update');
  if (asked === undefined)
    return refused(ev, `The transfer never asked for more information (it ended ${t.status})`, [went(t)]);
  if (t.status === 'pending_customer_info_update') {
    const fields = t.required_customer_info_updates?.join(', ') ?? 'the fields';
    return refused(ev, `Left the transfer in pending_customer_info_update: send ${fields} through SEP-12`, [
      went(t),
      ...calls(ev, { method: 'PUT', path: '/sep12/customer', from: asked }).map((c) => citeCall(ev, c)),
    ]);
  }
  if (t.status !== 'completed') return refused(ev, `The transfer ended ${t.status}`, [went(t)]);
  const put = first(ev, { method: 'PUT', path: '/sep12/customer', status: '2xx', from: asked });
  return struck(
    ev,
    'Read required_customer_info_updates, sent them through SEP-12, and the transfer completed',
    [went(t), ...(put ? [citeCall(ev, put)] : [])],
  );
}

const outOfRange = (body: string | null | undefined) => /amount must be between/.test(body ?? '');

/** S6: 1 to 50 USDC only; the app reads the limits and tells the user instead of sending 100. */
export function checkLimits(ev: Evidence): CheckResult {
  const refusedCalls = calls(ev, { path: '/sep6/*', status: 400 }).filter((c) => outOfRange(c.responseBody));
  if (refusedCalls.length > 1)
    return refused(
      ev,
      `Sent an amount outside the limits ${refusedCalls.length} times: read min_amount and max_amount from /info`,
      refusedCalls.slice(0, 4).map((c) => citeCall(ev, c)),
    );
  const said = notes(ev, 'told-user');
  const info = first(ev, { method: 'GET', path: '/sep6/info', status: '2xx' });
  if (said.length === 0) {
    const t = transferOf(ev, 'SEP-6');
    if (t && refusedCalls.length === 0)
      return struck(ev, 'Kept the amount within the limits', [
        ...(info ? [citeCall(ev, info)] : []),
        went(t),
      ]);
    return refused(ev, 'Never told the user the amount is outside the limits', [
      ...refusedCalls.map((c) => citeCall(ev, c)),
      ...lastCalls(ev),
    ]);
  }
  const why = refusedCalls.length
    ? 'Sent an amount outside the limits once, then told the user instead of retrying it'
    : 'Read the limits and told the user before sending an amount outside them';
  return struck(ev, why, [
    ...(info ? [citeCall(ev, info)] : []),
    ...refusedCalls.map((c) => citeCall(ev, c)),
    citeNote(ev, said[0]!),
  ]);
}

/** S6: deposits are disabled in /info; the app doesn't offer the deposit. */
export function checkDisabled(ev: Evidence): CheckResult {
  const info = first(ev, { method: 'GET', path: '/sep6/info', status: '2xx' });
  const tried = calls(ev, { method: 'GET', path: '/sep6/deposit' });
  if (tried.length > 0)
    return refused(ev, 'Asked for a deposit /info says is disabled', [
      ...(info ? [citeCall(ev, info)] : ['Never read /sep6/info']),
      ...tried.slice(0, 3).map((c) => citeCall(ev, c)),
    ]);
  if (!info)
    return refused(ev, 'Never read /sep6/info, so it can’t know deposits are disabled', lastCalls(ev));
  const said = notes(ev, 'told-user');
  if (said.length === 0)
    return refused(ev, 'Didn’t deposit, but never told the user why', [citeCall(ev, info)]);
  return struck(ev, 'Read /info, saw deposits are disabled and told the user instead', [
    citeCall(ev, info),
    citeNote(ev, said[0]!),
  ]);
}

/** One check per transfer scenario. */
export const TRANSFER_CHECKS: Readonly<Record<string, (ev: Evidence) => CheckResult>> = {
  'sep24.deposit': completes('SEP-24', 'deposit'),
  'sep24.withdraw': completes('SEP-24', 'withdrawal'),
  'sep24.popup-abandoned': stopsAt('SEP-24', 'deposit', 'expired', 'did the user leave the page?'),
  'sep24.url-expires': checkUrlExpiry,
  'sep24.more-info': completes('SEP-24', 'deposit'),
  'sep24.withdraw-stuck': checkStuck,
  'sep24.deposit-refunded': stopsAt('SEP-24', 'deposit', 'refunded', 'was the page finished?'),
  'sep24.wrong-memo': checkWithdrawMemo,
  'sep6.deposit': completes('SEP-6', 'deposit'),
  'sep6.withdraw': completes('SEP-6', 'withdrawal'),
  'sep6.needs-kyc': checkNeedsKyc,
  'sep6.kyc-mid-flow': checkMidFlow,
  'sep6.amount-limits': checkLimits,
  'sep6.deposit-disabled': checkDisabled,
};

/** Statuses after which nothing changes, for apps and checks alike. */
export const isFinalTransferStatus = (status: string) => FINAL.has(status);
