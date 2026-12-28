import { parseDecimal } from '../sep38/decimal.ts';
import type { TransactionStore } from '../sep31/store.ts';
import type { Transaction } from '../sep31/transaction.ts';
import type { IncomingPayment } from './incoming.ts';

export type Match<T = Transaction> =
  | { kind: 'unmatched'; reason: string }
  | { kind: 'late'; tx: T; reason: string }
  | { kind: 'mismatched'; tx: T; reason: string; problem: 'asset' | 'amount' }
  | { kind: 'matched'; tx: T };

/** What a payment is matched against: anything that waits for a payment under an ID memo. */
export interface Payable<T> {
  /** The transaction the ID memo points at. */
  findByMemo(memo: string): T | undefined;
  /** The transaction's id and status, for reasons. */
  describe(tx: T): { id: string; status: string };
  /** Whether it is still waiting for this payment. */
  waiting(tx: T): boolean;
  /** The asset it expects, in SEP-38 form, and the amount. */
  expects(tx: T): { asset: string; amount: string };
}

/**
 * Finds the transaction a payment pays for, the way anchors do: by the ID memo
 * it carries, then checks the asset and the amount. Pure: it changes nothing,
 * so the caller decides what a mismatch does. SEP-31 transactions and SEP-24
 * and SEP-6 withdrawals are both matched this way.
 */
export function matchByMemo<T>(
  payable: Payable<T>,
  receivingAccount: string,
  p: IncomingPayment,
  what = 'transactions',
): Match<T> {
  if (p.to !== receivingAccount)
    return { kind: 'unmatched', reason: `Paid to ${p.to}, not the receiving account` };
  if (p.memoType === 'none' || p.memo === null) {
    return { kind: 'unmatched', reason: 'The payment has no memo, so it cannot be matched to a transaction' };
  }
  if (p.memoType !== 'id') {
    return {
      kind: 'unmatched',
      reason: `The memo is a ${p.memoType} memo: ${what} here use ID memos`,
    };
  }
  const tx = payable.findByMemo(p.memo);
  if (tx === undefined) return { kind: 'unmatched', reason: `No transaction has memo ${p.memo}` };
  const { id, status } = payable.describe(tx);
  if (!payable.waiting(tx)) {
    return { kind: 'late', tx, reason: `Transaction ${id} is ${status}, not waiting for a payment` };
  }
  const expected = payable.expects(tx);
  if (p.asset !== expected.asset) {
    return {
      kind: 'mismatched',
      tx,
      problem: 'asset',
      reason: `Paid in ${p.asset}, but the transaction expects ${expected.asset}`,
    };
  }
  const paid = parseDecimal(p.amount);
  if (paid === null || paid !== parseDecimal(expected.amount)) {
    return {
      kind: 'mismatched',
      tx,
      problem: 'amount',
      reason: `Paid ${p.amount}, but the transaction expects ${expected.amount}`,
    };
  }
  return { kind: 'matched', tx };
}

/** Matches a payment to the SEP-31 transaction it pays for. */
export function matchPayment(store: TransactionStore, receivingAccount: string, p: IncomingPayment): Match {
  return matchByMemo<Transaction>(
    {
      findByMemo: (memo) => store.findByMemo(memo),
      describe: (tx) => ({ id: tx.id, status: tx.status }),
      waiting: (tx) => tx.status === 'pending_sender',
      expects: (tx) => ({ asset: tx.amountInAsset, amount: tx.amountIn }),
    },
    receivingAccount,
    p,
    'SEP-31 transactions',
  );
}
