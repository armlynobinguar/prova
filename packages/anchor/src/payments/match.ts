import { parseDecimal } from '../sep38/decimal.ts';
import type { TransactionStore } from '../sep31/store.ts';
import type { Transaction } from '../sep31/transaction.ts';
import type { IncomingPayment } from './incoming.ts';

export type Match =
  | { kind: 'unmatched'; reason: string }
  | { kind: 'late'; tx: Transaction; reason: string }
  | { kind: 'mismatched'; tx: Transaction; reason: string; problem: 'asset' | 'amount' }
  | { kind: 'matched'; tx: Transaction };

/**
 * Finds the transaction a payment pays for, the way receiving anchors do: by
 * the ID memo it carries, then checks the asset and the amount. Pure: it
 * changes nothing, so the caller decides what a mismatch does.
 */
export function matchPayment(store: TransactionStore, receivingAccount: string, p: IncomingPayment): Match {
  if (p.to !== receivingAccount)
    return { kind: 'unmatched', reason: `Paid to ${p.to}, not the receiving account` };
  if (p.memoType === 'none' || p.memo === null) {
    return { kind: 'unmatched', reason: 'The payment has no memo, so it cannot be matched to a transaction' };
  }
  if (p.memoType !== 'id') {
    return {
      kind: 'unmatched',
      reason: `The memo is a ${p.memoType} memo: SEP-31 transactions here use ID memos`,
    };
  }
  const tx = store.findByMemo(p.memo);
  if (!tx) return { kind: 'unmatched', reason: `No transaction has memo ${p.memo}` };
  if (tx.status !== 'pending_sender') {
    return { kind: 'late', tx, reason: `Transaction ${tx.id} is ${tx.status}, not waiting for a payment` };
  }
  if (p.asset !== tx.amountInAsset) {
    return {
      kind: 'mismatched',
      tx,
      problem: 'asset',
      reason: `Paid in ${p.asset}, but the transaction expects ${tx.amountInAsset}`,
    };
  }
  const paid = parseDecimal(p.amount);
  if (paid === null || paid !== parseDecimal(tx.amountIn)) {
    return {
      kind: 'mismatched',
      tx,
      problem: 'amount',
      reason: `Paid ${p.amount}, but the transaction expects ${tx.amountIn}`,
    };
  }
  return { kind: 'matched', tx };
}
