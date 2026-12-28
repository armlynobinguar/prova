import { parseSubject } from '../auth/subject.ts';
import { statusOf } from '../sep12/kyc.ts';
import type { KycRules } from '../sep12/rules.ts';
import type { CustomerStore } from '../sep12/store.ts';
import type { TransferDesk } from '../transfer/desk.ts';

/** A SEP-6 403 that isn't about the token: the anchor needs to know the customer first. */
export type CustomerInfoAnswer =
  | { type: 'non_interactive_customer_info_needed'; fields: string[] }
  | { type: 'customer_info_status'; status: 'pending' | 'denied'; more_info_url?: string; eta?: number };

/**
 * What SEP-6 must say before a deposit or withdrawal can start, or null when
 * the customer is known well enough. A rejected customer is denied; fields the
 * rules ask for and SEP-12 doesn't have yet are needed; a customer SEP-12 is
 * still processing is pending.
 */
export function customerInfoAnswer(
  sub: string,
  o: { desk: TransferDesk; customers: CustomerStore; kyc: KycRules; now: number },
): CustomerInfoAnswer | null {
  const subject = parseSubject(sub);
  if (!subject) return null;
  const own = o.customers.list().filter((c) => c.account === subject.account && c.memo === subject.memo);
  const statuses = own.map((c) => statusOf(c, o.kyc, o.now));
  if (statuses.includes('REJECTED')) return { type: 'customer_info_status', status: 'denied' };
  const given = o.desk.providedFields(sub);
  const missing = o.desk.rules.kycFields.filter((f) => !given.has(f));
  if (missing.length > 0) return { type: 'non_interactive_customer_info_needed', fields: missing };
  if (o.desk.rules.kycFields.length > 0 && statuses.includes('PROCESSING'))
    return { type: 'customer_info_status', status: 'pending', eta: Math.max(1, o.kyc.processingSeconds) };
  return null;
}
