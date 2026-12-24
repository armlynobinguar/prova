import type { SepCall } from './call.ts';
import type { Endpoints, Route, Sep } from './sep.ts';
import { requestKey, tokenKey, type Known } from './known.ts';
import { errorText, seconds } from './read.ts';
import { check, type Check } from './types.ts';

/** The shortest wait before trying a failed request again, as the runner asks too. */
export const MIN_RETRY_MS = 500;
/** The shortest sensible time between two polls: a second, with a little slack for timers. */
export const MIN_POLL_MS = 900;

const ENDPOINT: Record<Exclude<Sep, 'SEP-1'>, [keyof Endpoints, string]> = {
  'SEP-10': ['auth', 'WEB_AUTH_ENDPOINT'],
  'SEP-12': ['kyc', 'KYC_SERVER'],
  'SEP-38': ['quotes', 'ANCHOR_QUOTE_SERVER'],
  'SEP-31': ['payments', 'DIRECT_PAYMENT_SERVER'],
  'SEP-24': ['interactive', 'TRANSFER_SERVER_SEP0024'],
  'SEP-6': ['transfer', 'TRANSFER_SERVER'],
};

/** The endpoint should be the one stellar.toml names, not one written into the app. */
export function checkEndpoint(call: SepCall, known: Known): Check[] {
  // The SEP-24 popup is wherever the anchor's interactive URL said: no toml key names it.
  if (call.sep === 'SEP-1' || call.route === 'payment' || call.route === 'interactive/page') return [];
  const toml = known.tomlFor(call);
  if (!toml) return [check('endpoint', null, 'No stellar.toml read for this host in this tab yet', 'SEP-1')];
  const [key, name] = ENDPOINT[call.sep];
  const listed = toml.endpoints[key];
  if (!listed) return [check('endpoint', false, `stellar.toml lists no ${name}`, 'SEP-1')];
  const right = call.url === listed || ['/', '?'].some((c) => call.url.startsWith(listed + c));
  return [
    right
      ? check('endpoint', true, `Endpoint comes from ${name}`, 'SEP-1')
      : check('endpoint', false, `stellar.toml says ${name} is ${listed}`, 'SEP-1'),
  ];
}

const needsToken = (sep: Sep, route: Route) =>
  sep === 'SEP-12' ||
  (sep === 'SEP-38' && route === 'quote') ||
  (sep === 'SEP-31' && ['transactions', 'transaction', 'transaction/callback'].includes(route)) ||
  ((sep === 'SEP-24' || sep === 'SEP-6') && !['info', 'interactive/page', 'other'].includes(route));

/** Protected endpoints need a SEP-10 token, and a refused one shouldn't be tried twice. */
export function checkToken(call: SepCall, known: Known): Check[] {
  if (!needsToken(call.sep, call.route)) return [];
  if (!call.bearer)
    return [check('token', false, 'No bearer token: log in with SEP-10 first and send it', 'SEP-10')];
  const key = tokenKey(call);
  if (key && known.refusedTokens.has(key))
    return [check('token', false, 'The anchor already refused this token: log in again first', 'SEP-10')];
  return [check('token', true, 'Bearer JWT present', 'SEP-10')];
}

/** After a 5xx, a 429 or no answer at all, the same request should wait before it is tried again. */
export function checkRetry(call: SepCall, known: Known): Check[] {
  const last = known.last.get(requestKey(call));
  if (!last || !(last.status === 0 || last.status === 429 || last.status >= 500)) return [];
  const waited = Math.max(0, call.at - last.at - last.ms);
  const why = last.status === 0 ? 'a failed request' : `a ${last.status}`;
  return [
    waited < MIN_RETRY_MS
      ? check(
          'retry',
          false,
          `Retried ${seconds(waited)} after ${why}: wait at least 0.5 s, then longer`,
          'Prova',
        )
      : check('retry', true, `Waited ${seconds(waited)} after ${why} before retrying`, 'Prova'),
  ];
}

/** What the anchor refused and why. Often that is the scenario doing its job, so it never fails by itself. */
export function noteAnswer(call: SepCall): Check[] {
  if (call.status === 0)
    return [check('answer', null, `No answer: ${call.error ?? 'the request failed'}`, 'Prova')];
  if (call.status < 400) return [];
  const said = errorText(call.responseBody);
  return [check('answer', null, `The anchor answered ${call.status}${said ? `: ${said}` : ''}`, call.sep)];
}

/** Two polls of the same thing should be about a second apart or more. */
export function checkPolling(call: SepCall, known: Known): Check[] {
  const last = known.last.get(requestKey(call));
  if (!last || last.status === 0 || last.status >= 400) return [];
  const gap = call.at - last.at;
  return [
    gap < MIN_POLL_MS
      ? check('polling', false, `Polled again after ${seconds(gap)}: wait at least 1 s`, 'Prova')
      : check('polling', true, 'Polled at a sensible interval', 'Prova'),
  ];
}
