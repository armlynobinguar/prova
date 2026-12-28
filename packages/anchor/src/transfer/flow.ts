import { TRANSFER_FINAL, type Transfer, type TransferStatus } from './transaction.ts';

/**
 * Where each status may go next, in the paths Prova plays. A real anchor can
 * take others; these keep a test from ever seeing a transfer jump backwards.
 */
export const TRANSFER_NEXT: Readonly<Record<TransferStatus, readonly TransferStatus[]>> = {
  incomplete: ['pending_user_transfer_start', 'pending_anchor', 'expired', 'error'],
  pending_user_transfer_start: [
    'pending_user_transfer_complete',
    'pending_anchor',
    'pending_customer_info_update',
    'expired',
    'refunded',
    'error',
  ],
  pending_user_transfer_complete: ['pending_anchor', 'refunded', 'error'],
  pending_customer_info_update: [
    'pending_user_transfer_start',
    'pending_anchor',
    'expired',
    'refunded',
    'error',
  ],
  pending_anchor: [
    'pending_customer_info_update',
    'pending_external',
    'pending_stellar',
    'completed',
    'refunded',
    'error',
  ],
  pending_external: ['completed', 'refunded', 'error'],
  pending_stellar: ['completed', 'error'],
  on_hold: ['pending_anchor', 'refunded', 'error'],
  pending_trust: ['pending_stellar', 'error'],
  pending_user: ['pending_anchor', 'error'],
  completed: [],
  refunded: [],
  expired: [],
  no_market: [],
  too_small: [],
  too_large: [],
  error: [],
};

export function isFinalTransfer(status: TransferStatus): boolean {
  return TRANSFER_FINAL.includes(status);
}

export class IllegalTransferMove extends Error {
  constructor(
    public readonly from: TransferStatus,
    public readonly to: TransferStatus,
  ) {
    super(`A transfer cannot go from ${from} to ${to}`);
    this.name = 'IllegalTransferMove';
  }
}

/**
 * Moves a transfer to `to`, recording the change. Returns false when it is
 * already there; throws on a move the SEPs wouldn't make.
 */
export function moveTransfer(tx: Transfer, to: TransferStatus, now: number, message?: string): boolean {
  if (tx.status === to) return false;
  if (!TRANSFER_NEXT[tx.status].includes(to)) throw new IllegalTransferMove(tx.status, to);
  tx.status = to;
  tx.statusAt = now;
  tx.message = message ?? null;
  tx.updatedAt = now;
  if (to === 'completed') tx.completedAt = now;
  tx.history.push(message ? { status: to, at: now, message } : { status: to, at: now });
  return true;
}
