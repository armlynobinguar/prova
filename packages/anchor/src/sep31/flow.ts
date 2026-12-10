import { FINAL_STATUSES, type Sep31Status, type Transaction } from './transaction.ts';

/**
 * Where each status may go next. A real anchor can take other paths; these are
 * the ones Prova plays, so a test never sees a transaction jump backwards.
 */
export const NEXT: Readonly<Record<Sep31Status, readonly Sep31Status[]>> = {
  pending_sender: ['pending_stellar', 'pending_receiver', 'expired', 'error', 'refunded'],
  pending_stellar: ['pending_receiver', 'error', 'refunded'],
  pending_receiver: ['pending_external', 'pending_customer_info_update', 'completed', 'error', 'refunded'],
  pending_external: ['completed', 'error', 'refunded'],
  pending_customer_info_update: ['pending_receiver', 'error', 'refunded'],
  completed: [],
  refunded: [],
  expired: [],
  error: [],
};

export function isFinal(status: Sep31Status): boolean {
  return FINAL_STATUSES.includes(status);
}

export class IllegalTransition extends Error {
  constructor(
    public readonly from: Sep31Status,
    public readonly to: Sep31Status,
  ) {
    super(`A SEP-31 transaction cannot go from ${from} to ${to}`);
    this.name = 'IllegalTransition';
  }
}

/**
 * Moves a transaction to `to`, recording the change. Returns false when it is
 * already there (nothing to notify); throws on a move SEP-31 wouldn't make.
 */
export function moveTo(tx: Transaction, to: Sep31Status, now: number, message?: string): boolean {
  if (tx.status === to) return false;
  if (!NEXT[tx.status].includes(to)) throw new IllegalTransition(tx.status, to);
  tx.status = to;
  tx.message = message ?? null;
  tx.updatedAt = now;
  if (to === 'completed') tx.completedAt = now;
  tx.history.push(message ? { status: to, at: now, message } : { status: to, at: now });
  return true;
}
