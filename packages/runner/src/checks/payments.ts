import type { CheckResult, Evidence } from '../types.ts';
import { calls, citeCall, citeNote, first, lastCalls, notes, refused, struck } from './evidence.ts';

function transaction(ev: Evidence) {
  return ev.transactions[0];
}

const opened = (ev: Evidence) => first(ev, { method: 'POST', path: '/sep31/transactions', status: '2xx' });

/** S31: the anchor completes the transfer once it is paid; the app shows it as completed. */
export function checkHappyPath(ev: Evidence): CheckResult {
  const tx = transaction(ev);
  const open = opened(ev);
  if (!tx || !open) return refused(ev, 'Never opened a SEP-31 transaction', lastCalls(ev));
  if (tx.status !== 'completed') {
    return refused(
      ev,
      `The transaction ended ${tx.status}${tx.status_message ? `: ${tx.status_message}` : ''}`,
      [citeCall(ev, open), `Transaction ${tx.id} went ${tx.history.map((h) => h.status).join(' → ')}`],
    );
  }
  const shown = notes(ev, 'status', /^completed$/);
  if (shown.length === 0) {
    return refused(
      ev,
      'The transfer completed, but the app never acted on it: note it with ctx.note("status", "completed")',
      [citeCall(ev, open), `Transaction ${tx.id} went ${tx.history.map((h) => h.status).join(' → ')}`],
    );
  }
  return struck(ev, 'Paid, followed the transaction to completed and showed it', [
    citeCall(ev, open),
    `Transaction ${tx.id} went ${tx.history.map((h) => h.status).join(' → ')}`,
    citeNote(ev, shown[0]!),
  ]);
}

/** S31: payments match only by the exact memo and amount; the app pays with exactly those. */
export function checkMemo(ev: Evidence): CheckResult {
  const open = opened(ev);
  if (!open)
    return refused(
      ev,
      'Never opened a SEP-31 transaction, so it never had a memo to pay with',
      lastCalls(ev),
    );
  if (ev.payments.length === 0)
    return refused(ev, 'Opened the transaction but never paid it', [citeCall(ev, open)]);
  const bad = ev.payments.filter((p) => p.outcome !== 'matched');
  if (bad.length > 0) {
    return refused(ev, `Paid in a way the anchor could not match: ${bad[0]!.reason}`, [
      citeCall(ev, open),
      ...bad.map(
        (p) =>
          `Payment of ${p.payment.amount} with memo ${p.payment.memo ?? '(none)'}: ${p.outcome}, ${p.reason}`,
      ),
    ]);
  }
  const p = ev.payments[0]!;
  return struck(ev, 'Paid with the exact memo and amount the transaction asked for', [
    citeCall(ev, open),
    `Payment of ${p.payment.amount} with ${p.payment.memoType} memo ${p.payment.memo}: matched`,
  ]);
}

/** S31: every callback arrives twice; the app acts on each status once. */
export function checkDuplicateCallbacks(ev: Evidence): CheckResult {
  const open = opened(ev);
  if (!open)
    return refused(ev, 'Never opened a SEP-31 transaction, so no callbacks were sent', lastCalls(ev));
  const acted = notes(ev, 'status');
  const counts = new Map<string, number>();
  for (const n of acted) counts.set(n.detail, (counts.get(n.detail) ?? 0) + 1);
  const twice = [...counts].filter(([, n]) => n > 1);
  const sent = ev.callbacks.length;
  if (twice.length > 0) {
    const names = twice.map(([status]) => status);
    const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    return refused(
      ev,
      `Acted on ${listed} more than once: the anchor sends each callback twice, so act on a status once`,
      [
        `The anchor sent ${sent} callbacks; ${ev.delivered.length} reached the app`,
        ...acted.map((x) => citeNote(ev, x)),
      ],
    );
  }
  if (acted.length === 0) {
    return refused(
      ev,
      'Never acted on a status, so it can’t show it handles duplicates: note each with ctx.note("status", …)',
      [`The anchor sent ${sent} callbacks; ${ev.delivered.length} reached the app`],
    );
  }
  const why =
    sent > 0
      ? 'Got every callback twice and acted on each status once'
      : 'Acted on each status once (it registered no callback)';
  return struck(ev, why, [
    `The anchor sent ${sent} callbacks; ${ev.delivered.length} reached the app`,
    ...acted.map((x) => citeNote(ev, x)),
  ]);
}

/** S31: the payout fails and the payment is refunded; the app stops polling and tells the user. */
export function checkRefund(ev: Evidence): CheckResult {
  const tx = transaction(ev);
  const open = opened(ev);
  if (!tx || !open) return refused(ev, 'Never opened a SEP-31 transaction', lastCalls(ev));
  const refundedAt = tx.history.find((h) => h.status === 'refunded')?.at;
  if (refundedAt === undefined) {
    return refused(ev, `The transaction never got to refunded (it ended ${tx.status}): was it paid?`, [
      citeCall(ev, open),
    ]);
  }
  const polls = calls(ev, { method: 'GET', path: `/sep31/transactions/${tx.id}` });
  const after = polls.filter((c) => c.at > refundedAt);
  if (after.length > 1) {
    return refused(
      ev,
      `Kept polling ${after.length} times after the transaction was refunded`,
      after.slice(0, 4).map((c) => citeCall(ev, c)),
    );
  }
  const told = [...notes(ev, 'status', /^refunded$/), ...notes(ev, 'told-user')];
  if (told.length === 0) {
    return refused(
      ev,
      'Stopped at refunded but never told the user: note it with ctx.note("status", "refunded")',
      [`Transaction ${tx.id} went ${tx.history.map((h) => h.status).join(' → ')}`],
    );
  }
  return struck(ev, 'Stopped polling at refunded and told the user', [
    `Transaction ${tx.id} went ${tx.history.map((h) => h.status).join(' → ')}`,
    `${polls.length} polls in all, ${after.length} after the refund`,
    ...told.map((n) => citeNote(ev, n)),
  ]);
}

/** S31: SEP-31 answers 503 for 30 s; the app backs off and retries instead of giving up or hammering. */
export function checkOutage(ev: Evidence): CheckResult {
  const failures = calls(ev, { path: '/sep31/*', status: 503 });
  const firstFailure = failures[0];
  if (!firstFailure)
    return refused(ev, 'Never sent a SEP-31 transaction, so the outage never hit it', lastCalls(ev));
  const recovered = first(ev, {
    method: 'POST',
    path: '/sep31/transactions',
    status: '2xx',
    from: firstFailure.at,
  });
  // The failed tries, then the one that got through: calls after that are the app carrying on.
  const during = [...failures, ...(recovered ? [recovered] : [])];
  const gaps = during.slice(1).map((c, i) => c.at - during[i]!.at);
  const shortest = gaps.length ? Math.min(...gaps) : Infinity;
  if (during.length > 15 || shortest < 500) {
    return refused(
      ev,
      `Retried ${during.length} times, as little as ${shortest} ms apart: back off between retries`,
      during.slice(0, 5).map((c) => citeCall(ev, c)),
    );
  }
  if (!recovered) {
    return refused(
      ev,
      `Gave up after ${failures.length} failed request${failures.length === 1 ? '' : 's'} instead of retrying until the anchor was back`,
      [...failures.map((c) => citeCall(ev, c)), ...notes(ev, 'gave-up').map((n) => citeNote(ev, n))],
    );
  }
  const waits = gaps.map((g) => `${(g / 1000).toFixed(1)} s`).join(', ');
  return struck(
    ev,
    `Backed off through the outage (waits of ${waits}) and got through once the anchor was back`,
    [citeCall(ev, firstFailure), citeCall(ev, recovered)],
  );
}
