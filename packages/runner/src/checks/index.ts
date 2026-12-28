import type { CheckResult, Evidence } from '../types.ts';
import { checkChallenge, checkJwtExpiry, checkToml, refusesToSign } from './auth.ts';
import { refused, struck } from './evidence.ts';
import { checkNeedsInfo, checkPairDeclined, checkQuoteExpiry, checkRejected } from './kyc-quotes.ts';
import { checkDuplicateCallbacks, checkHappyPath, checkMemo, checkOutage, checkRefund } from './payments.ts';
import { TRANSFER_CHECKS } from './transfers.ts';

/** Turns what happened in a run into a verdict for its scenario. */
export type Check = (ev: Evidence) => CheckResult;

/** One check per core and transfer scenario, each holding the app to the scenario's `expect`. */
export const CHECKS: Readonly<Record<string, Check>> = {
  'sep1.toml': checkToml,
  'sep10.challenge': checkChallenge,
  'sep10.jwt-expires': checkJwtExpiry,
  'sep10.wrong-network': refusesToSign('built for another network'),
  'sep10.bad-signature': refusesToSign('not signed by the toml’s SIGNING_KEY'),
  'sep12.needs-info': checkNeedsInfo,
  'sep12.rejected': checkRejected,
  'sep38.quote-expires': checkQuoteExpiry,
  'sep38.pair-declined': checkPairDeclined,
  'sep31.happy-path': checkHappyPath,
  'sep31.duplicate-callback': checkDuplicateCallbacks,
  'sep31.refund': checkRefund,
  'sep31.memo-mismatch': checkMemo,
  'sep31.anchor-5xx': checkOutage,
  ...TRANSFER_CHECKS,
};

/**
 * For a scenario Prova has no check for (one you wrote yourself): the app
 * passes if it finished on its own without throwing.
 */
export const finishesCleanly: Check = (ev) => {
  if (ev.timedOut) return refused(ev, 'Still running at the time limit');
  if (ev.error) return refused(ev, `Threw: ${ev.error}`);
  return struck(ev, 'Finished without an error (Prova has no specific check for this scenario)');
};

export const checkFor = (scenarioId: string): Check => CHECKS[scenarioId] ?? finishesCleanly;
