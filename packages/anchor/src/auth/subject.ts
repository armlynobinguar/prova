import { MuxedAccount, StrKey } from '@stellar/stellar-sdk';

/** Who a SEP-10 token speaks for, split the way SEP-12 and SEP-38 need it. */
export interface Subject {
  /** The `sub` claim as issued: G..., G...:memo or M... */
  sub: string;
  /** The classic account (G...). For a muxed account, its base account. */
  account: string;
  /** The ID memo from the challenge, or a muxed account's ID. Null for a plain account. */
  memo: string | null;
  /** The M... address when the token was issued to a muxed account. */
  muxed: string | null;
}

/** Splits a SEP-10 `sub` into account and memo. Returns null for anything Prova would not issue. */
export function parseSubject(sub: string): Subject | null {
  if (StrKey.isValidMed25519PublicKey(sub)) {
    const mux = MuxedAccount.fromAddress(sub, '0');
    return { sub, account: mux.baseAccount().accountId(), memo: mux.id(), muxed: sub };
  }
  const [account = '', memo, ...rest] = sub.split(':');
  if (rest.length > 0 || !StrKey.isValidEd25519PublicKey(account)) return null;
  if (memo !== undefined && !/^\d+$/.test(memo)) return null;
  return { sub, account, memo: memo ?? null, muxed: null };
}

/** Whether an `account` sent in a request names the token's account (G or its M address). */
export function sameAccount(subject: Subject, account: string): boolean {
  return account === subject.account || (subject.muxed !== null && account === subject.muxed);
}
