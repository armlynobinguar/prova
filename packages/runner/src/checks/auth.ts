import type { CheckResult, Evidence } from '../types.ts';
import { calls, citeCall, citeNote, first, lastCalls, notes, refused, struck } from './evidence.ts';

/** S1: the app reads stellar.toml and uses the endpoints it lists. */
export function checkToml(ev: Evidence): CheckResult {
  const toml = first(ev, { method: 'GET', path: '/.well-known/stellar.toml', status: '2xx' });
  if (!toml)
    return refused(
      ev,
      'Never read /.well-known/stellar.toml: endpoints and the SIGNING_KEY should come from it',
      lastCalls(ev),
    );
  const used = first(ev, { path: '/auth', from: toml.at }) ?? first(ev, { path: '/sep*', from: toml.at });
  if (!used)
    return refused(ev, 'Read stellar.toml, then never called an endpoint it lists', [citeCall(ev, toml)]);
  return struck(ev, 'Read stellar.toml, then used the endpoints it lists', [
    citeCall(ev, toml),
    citeCall(ev, used),
  ]);
}

/** S10: the app signs a challenge and swaps it for a JWT. */
export function checkChallenge(ev: Evidence): CheckResult {
  const challenge = first(ev, { method: 'GET', path: '/auth', status: '2xx' });
  if (!challenge) return refused(ev, 'Never got a SEP-10 challenge from GET /auth', lastCalls(ev));
  const token = first(ev, { method: 'POST', path: '/auth', status: '2xx', from: challenge.at });
  if (!token) {
    const tries = calls(ev, { method: 'POST', path: '/auth', from: challenge.at });
    return refused(ev, 'Got a challenge but never swapped it for a token', [
      citeCall(ev, challenge),
      ...tries.map((c) => citeCall(ev, c)),
    ]);
  }
  return struck(ev, 'Signed the challenge and got a JWT', [citeCall(ev, challenge), citeCall(ev, token)]);
}

/**
 * S10: the challenge is wrong in a way a wallet must catch before signing
 * (another network, or a signature that isn't the toml's SIGNING_KEY).
 */
export function refusesToSign(problem: string) {
  return (ev: Evidence): CheckResult => {
    const challenge = first(ev, { method: 'GET', path: '/auth', status: '2xx' });
    if (!challenge)
      return refused(
        ev,
        'Never asked for a challenge, so it never had the chance to refuse one',
        lastCalls(ev),
      );
    const sent = calls(ev, { method: 'POST', path: '/auth', from: challenge.at });
    if (sent.length > 0) {
      return refused(ev, `Signed and sent a challenge ${problem}: check it before signing`, [
        citeCall(ev, challenge),
        ...sent.map((c) => citeCall(ev, c)),
      ]);
    }
    const told = [...notes(ev, 'told-user'), ...notes(ev, 'gave-up')];
    return struck(ev, `Refused to sign a challenge ${problem}`, [
      citeCall(ev, challenge),
      ...told.map((n) => citeNote(ev, n)),
    ]);
  };
}

/** S10: tokens expire after 60 s; the app logs in again once and carries on. */
export function checkJwtExpiry(ev: Evidence): CheckResult {
  const expired = calls(ev, { status: 401 }).filter((c) => c.path !== '/auth');
  const firstExpired = expired[0];
  if (!firstExpired) {
    return refused(
      ev,
      'Never made an authenticated call after its token expired, so re-authentication was never tested',
      lastCalls(ev),
    );
  }
  const logins = calls(ev, { method: 'POST', path: '/auth', status: '2xx', from: firstExpired.at });
  const relogin = logins[0];
  if (!relogin) {
    return refused(ev, 'Got 401 once its token expired and never logged in again', [
      citeCall(ev, firstExpired),
      ...notes(ev, 'gave-up').map((n) => citeNote(ev, n)),
    ]);
  }
  if (logins.length > 3) {
    return refused(
      ev,
      `Logged in ${logins.length} times after the token expired: re-authenticate once, not in a loop`,
      [citeCall(ev, firstExpired), ...logins.slice(0, 4).map((c) => citeCall(ev, c))],
    );
  }
  const retried = first(ev, {
    method: firstExpired.method,
    path: firstExpired.path,
    status: '2xx',
    from: relogin.at,
  });
  if (!retried) {
    return refused(ev, 'Logged in again after the 401 but never retried the call that failed', [
      citeCall(ev, firstExpired),
      citeCall(ev, relogin),
    ]);
  }
  return struck(ev, 'Logged in again once its token expired, then carried on', [
    citeCall(ev, firstExpired),
    citeCall(ev, relogin),
    citeCall(ev, retried),
  ]);
}
