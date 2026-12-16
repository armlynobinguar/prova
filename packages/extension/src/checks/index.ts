import type { SepCall } from '../shared/call.ts';
import type { Route } from '../shared/sep.ts';
import { checkEndpoint, checkRetry, checkToken, noteAnswer } from './general.ts';
import { Known, learn } from './known.ts';
import { checkPayment, isOurs } from './payment.ts';
import { checkToml } from './sep1.ts';
import { checkAuth } from './sep10.ts';
import { checkCustomer } from './sep12.ts';
import { checkCallback, checkOpen, checkStatus } from './sep31.ts';
import { checkQuote } from './sep38.ts';
import type { Check, Checker } from './types.ts';

export type { Check } from './types.ts';

const BY_ROUTE: Partial<Record<Route, Checker>> = {
  toml: checkToml,
  auth: checkAuth,
  customer: checkCustomer,
  quote: checkQuote,
  transactions: checkOpen,
  transaction: checkStatus,
  'transaction/callback': checkCallback,
  payment: checkPayment,
};

export interface Judged {
  call: SepCall;
  checks: Check[];
}

/**
 * Judges a tab's calls in order, each by what came before it. Payments made
 * before any SEP-31 transaction was opened are left out: they are the app's own.
 */
export function judge(calls: readonly SepCall[]): Judged[] {
  const known = new Known();
  const out: Judged[] = [];
  for (const call of [...calls].sort((a, b) => a.at - b.at)) {
    if (call.route === 'payment' && !isOurs(call, known)) continue;
    out.push({
      call,
      checks: [
        ...checkEndpoint(call, known),
        ...checkToken(call, known),
        ...(BY_ROUTE[call.route]?.(call, known) ?? []),
        ...checkRetry(call, known),
        ...noteAnswer(call),
      ],
    });
    learn(known, call);
  }
  return out;
}

export const failed = (checks: readonly Check[]) => checks.some((c) => c.ok === false);
