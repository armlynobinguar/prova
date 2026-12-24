import { verifyCallback } from '@prova/anchor';
import { isClientError, needToken, refused, secs, struck, unchecked } from '../finding.ts';
import { cite, keep } from '../http.ts';
import type { Received } from '../inbox.ts';
import type { Finding, Probe, ProbeContext } from '../types.ts';

/** How old a callback may be when it lands, as the mock anchor's own receivers allow. */
export const MAX_AGE_SECONDS = 120;

/** The callback the first probe waited for, or why there is none to judge. */
function receivedOrWhy(ctx: ProbeContext): Received | Finding {
  const cb = ctx.learned.callback;
  if (!cb) return unchecked('Needs the anchor to take a callback URL, and it didn’t');
  if (!cb.received)
    return unchecked(
      `No callback came within ${secs(ctx.callbackWaitMs)}: SEP-31 anchors call back when a status changes, and none did. Pass --callback-wait to wait longer`,
    );
  return cb.received;
}

/** The signature header, read: t=<timestamp>, s=<signature>. */
function parts(header: string): { t: number | null; s: string | null } {
  const found = Object.fromEntries(
    header.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = Number(found.t);
  return { t: Number.isInteger(t) ? t : null, s: found.s || null };
}

const accepted: Probe = {
  id: 'callbacks.accepted',
  code: 'C1',
  group: 'Callbacks',
  name: 'Takes a callback URL',
  does: 'Prova gives the transaction it opened a callback URL with PUT /transactions/:id/callback, then waits for a callback',
  expect: 'answers 2xx, and POSTs the transaction to the URL when its status changes',
  feeds: true,
  async run(ctx) {
    const missing = needToken(ctx);
    if (missing) return missing;
    if (!ctx.inbox)
      return unchecked(
        'A Testnet anchor can’t reach a receiver on this machine: pass --callback-url with a public tunnel to it (see the docs)',
      );
    const tx = ctx.learned.transaction;
    if (!tx) return unchecked('Needs a SEP-31 transaction to call back about, and none was opened');
    const from = ctx.inbox.received.length;
    const reply = await ctx.http.send(
      'SEP-31',
      'PUT',
      `${ctx.learned.endpoints.payments}/transactions/${encodeURIComponent(tx.id)}/callback`,
      { json: { url: ctx.inbox.url }, token: ctx.learned.token },
    );
    const cited = [cite(reply)];
    if ([404, 405, 501].includes(reply.status))
      return unchecked(`The anchor doesn’t take SEP-31 callbacks (${reply.status})`, cited);
    if (reply.status < 200 || reply.status >= 300)
      return isClientError(reply.status)
        ? refused(`The callback URL ${ctx.inbox.url} was refused`, cited)
        : refused(`PUT /transactions/:id/callback got ${reply.status || 'no answer'}`, cited);
    const received = await ctx.inbox.wait(from, ctx.callbackWaitMs);
    ctx.learned.callback = { from, received };
    if (received) {
      ctx.http.note({
        at: received.at,
        method: received.method,
        path: received.path,
        query: '',
        sep: 'SEP-31',
        status: 200,
        durationMs: 0,
        account: null,
        requestBody: keep(received.body),
        responseBody: null,
      });
      cited.push(
        `A callback reached ${ctx.inbox.url} ${received.signature ? 'with' : 'without'} a signature header`,
      );
    } else cited.push(`No callback within ${secs(ctx.callbackWaitMs)}`);
    return struck(`Took the callback URL ${ctx.inbox.url}`, cited);
  },
};

const signed: Probe = {
  id: 'callbacks.signed',
  code: 'C2',
  group: 'Callbacks',
  name: 'Signs callbacks with its SIGNING_KEY',
  does: 'Prova checks the callback’s Signature header against SIGNING_KEY, over <timestamp>.<host>.<body>',
  expect: 'signs every callback with the key in its stellar.toml',
  async run(ctx) {
    const got = receivedOrWhy(ctx);
    if (!('body' in got)) return got;
    const key = ctx.learned.signingKey;
    if (!key) return unchecked('The stellar.toml has no SIGNING_KEY to check against');
    if (!got.signature)
      return refused('The callback came unsigned: a receiver can’t tell it from a forgery', [
        `Headers: ${Object.keys(got.headers).join(', ')}`,
      ]);
    const check = verifyCallback(
      got.signature,
      key,
      ctx.inbox!.url,
      got.body,
      Math.floor(got.at / 1000),
      Infinity,
    );
    const cited = [
      `Signature: ${got.signature.slice(0, 120)}`,
      `Checked against ${key} for host ${new URL(ctx.inbox!.url).host}`,
    ];
    if (!check.ok) return refused(`The callback’s signature doesn’t check out: ${check.error}`, cited);
    return struck('The callback is signed by SIGNING_KEY', cited);
  },
};

const fresh: Probe = {
  id: 'callbacks.fresh',
  code: 'C3',
  group: 'Callbacks',
  name: 'Sends fresh callbacks',
  does: 'Prova compares the timestamp in the callback’s signature with when it arrived',
  expect: `signs it within ${MAX_AGE_SECONDS} s of sending, so a receiver can refuse replays`,
  async run(ctx) {
    const got = receivedOrWhy(ctx);
    if (!('body' in got)) return got;
    if (!got.signature) return unchecked('The callback came unsigned, so it carries no timestamp');
    const { t } = parts(got.signature);
    if (t === null)
      return refused('The signature header has no t=<timestamp>', [
        `Signature: ${got.signature.slice(0, 120)}`,
      ]);
    const age = Math.round(got.at / 1000 - t);
    const cited = [
      `Signed at ${new Date(t * 1000).toISOString()}, arrived ${new Date(got.at).toISOString()}`,
    ];
    if (Math.abs(age) > MAX_AGE_SECONDS)
      return refused(
        `The callback was ${Math.abs(age)} s ${age > 0 ? 'old' : 'in the future'}: receivers refuse it as stale`,
        cited,
      );
    return struck(`Arrived ${Math.abs(age)} s after it was signed`, cited);
  },
};

export const CALLBACK_PROBES: readonly Probe[] = [accepted, signed, fresh];
