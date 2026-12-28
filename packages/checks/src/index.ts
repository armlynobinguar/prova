import type { SepCall } from './call.ts';
import type { Route } from './sep.ts';
import { checkEndpoint, checkRetry, checkToken, noteAnswer } from './general.ts';
import { Known, learn } from './known.ts';
import { checkPayment, isOurs } from './payment.ts';
import { checkToml } from './sep1.ts';
import { checkAuth } from './sep10.ts';
import { checkCustomer } from './sep12.ts';
import { checkCallback, checkOpen, checkStatus } from './sep31.ts';
import { checkQuote } from './sep38.ts';
import {
  checkInteractive,
  checkPage,
  checkProgrammatic,
  checkTransferList,
  checkTransferStatus,
} from './transfer.ts';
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

/** SEP-24 and SEP-6 share route names with SEP-31, so they have their own. */
const TRANSFER_BY_ROUTE: Partial<Record<Route, Checker>> = {
  interactive: checkInteractive,
  'interactive/page': checkPage,
  deposit: checkProgrammatic,
  withdraw: checkProgrammatic,
  transaction: checkTransferStatus,
  transactions: checkTransferList,
};

const checkerFor = (call: SepCall) =>
  (call.sep === 'SEP-24' || call.sep === 'SEP-6' ? TRANSFER_BY_ROUTE : BY_ROUTE)[call.route];

export interface Judged {
  call: SepCall;
  checks: Check[];
}

function checksOf(call: SepCall, known: Known): Check[] {
  return [
    ...checkEndpoint(call, known),
    ...checkToken(call, known),
    ...(checkerFor(call)?.(call, known) ?? []),
    ...checkRetry(call, known),
    ...noteAnswer(call),
  ];
}

/** Judges calls as they come, each by what came before it. */
export class Judge {
  private readonly known = new Known();

  /** The checks on a call that was made. What it taught counts for the next one. */
  add(call: SepCall): Check[] {
    const checks = checksOf(call, this.known);
    learn(this.known, call);
    return checks;
  }

  /**
   * What would be said of a request if it were sent now. Nothing is learned
   * from it. What depends on the answer, or on how soon it is sent, is left out.
   */
  ahead(call: Omit<SepCall, 'status' | 'responseBody' | 'ms'>): Check[] {
    const draft = { ...call, status: 0, responseBody: null, ms: 0 };
    return checksOf(draft, this.known).filter((c) => !['answer', 'polling', 'retry'].includes(c.id));
  }

  /** Whether a payment belongs to a transaction seen so far. Any other is the app's own business. */
  concerns(call: Pick<SepCall, 'route' | 'requestBody'>): boolean {
    return call.route !== 'payment' || isOurs(call, this.known);
  }
}

/**
 * Judges a tab's calls in order, each by what came before it. Payments made
 * before any SEP-31 transaction was opened are left out: they are the app's own.
 */
export function judge(calls: readonly SepCall[]): Judged[] {
  const judge = new Judge();
  return [...calls]
    .sort((a, b) => a.at - b.at)
    .flatMap((call) => (judge.concerns(call) ? [{ call, checks: judge.add(call) }] : []));
}

export const failed = (checks: readonly Check[]) => checks.some((c) => c.ok === false);
