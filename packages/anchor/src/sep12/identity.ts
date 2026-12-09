import { sameAccount, type Subject } from '../auth/subject.ts';
import { CUSTOMER_TYPES, DEFAULT_CUSTOMER_TYPE } from './fields.ts';
import type { Customer, CustomerStore } from './store.ts';

/** The SEP-12 parameters that say which customer a request is about. */
export interface Addressing {
  id?: string | undefined;
  account?: string | undefined;
  memo?: string | undefined;
  memo_type?: string | undefined;
  type?: string | undefined;
  transaction_id?: string | undefined;
}

export interface Who {
  account: string;
  memo: string | null;
  type: string;
}

export type Refusal = { ok: false; status: 400 | 403 | 404; error: string };
export type Resolved = { ok: true; who: Who; customer: Customer | undefined } | Refusal;

/**
 * Checks a request's addressing against its SEP-10 token, as SEP-12 asks:
 * `account` must be the token's account, and a token issued with a memo (or to
 * a muxed account) only reaches that memo. A token without a memo may name any
 * memo, so the owner of a shared account can register its users.
 */
export function resolveWho(subject: Subject, params: Addressing): { ok: true; who: Who } | Refusal {
  if (params.account !== undefined && !sameAccount(subject, params.account)) {
    return { ok: false, status: 403, error: 'account does not match the SEP-10 token' };
  }
  if (params.memo_type !== undefined && params.memo_type !== 'id') {
    return { ok: false, status: 400, error: 'memo_type must be id: Prova only issues tokens with ID memos' };
  }
  if (params.memo !== undefined && !/^\d+$/.test(params.memo)) {
    return { ok: false, status: 400, error: 'memo must be a positive integer (an ID memo)' };
  }
  if (params.memo !== undefined && subject.memo !== null && params.memo !== subject.memo) {
    return { ok: false, status: 403, error: 'memo does not match the SEP-10 token' };
  }
  if (params.transaction_id !== undefined && params.type === undefined) {
    return { ok: false, status: 400, error: 'type is required when transaction_id is sent' };
  }
  const type = params.type ?? DEFAULT_CUSTOMER_TYPE;
  if (!Object.hasOwn(CUSTOMER_TYPES, type)) {
    return { ok: false, status: 400, error: `type must be one of ${Object.keys(CUSTOMER_TYPES).join(', ')}` };
  }
  return { ok: true, who: { account: subject.account, memo: params.memo ?? subject.memo, type } };
}

/**
 * Finds the customer a request means. With an `id`, it must exist and belong to
 * the token's account (and memo, if the token has one), or the answer is 404.
 */
export function resolveCustomer(store: CustomerStore, subject: Subject, params: Addressing): Resolved {
  const resolved = resolveWho(subject, params);
  if (!resolved.ok) return resolved;
  if (params.id === undefined) {
    const { account, memo, type } = resolved.who;
    return { ok: true, who: resolved.who, customer: store.find(account, memo, type) };
  }
  const customer = store.get(params.id);
  const owned =
    customer !== undefined &&
    customer.account === subject.account &&
    (subject.memo === null || customer.memo === subject.memo);
  if (!owned) return { ok: false, status: 404, error: `No customer with id ${params.id}` };
  return { ok: true, who: { account: customer.account, memo: customer.memo, type: customer.type }, customer };
}
