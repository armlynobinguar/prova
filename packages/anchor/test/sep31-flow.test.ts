import { describe, expect, it } from 'vitest';
import { IllegalTransition, isFinal, moveTo, NEXT } from '../src/sep31/flow.ts';
import { FINAL_STATUSES } from '../src/sep31/transaction.ts';
import { makeTransaction } from './sep31-fixtures.ts';

describe('moveTo', () => {
  it('records each change with its time', () => {
    const tx = makeTransaction();
    expect(moveTo(tx, 'pending_receiver', 2_000)).toBe(true);
    expect(moveTo(tx, 'completed', 3_000)).toBe(true);
    expect(tx.status).toBe('completed');
    expect(tx.updatedAt).toBe(3_000);
    expect(tx.completedAt).toBe(3_000);
    expect(tx.history.map((h) => h.status)).toEqual(['pending_sender', 'pending_receiver', 'completed']);
  });

  it('keeps the reason for a status, and drops it on the next one', () => {
    const tx = makeTransaction();
    moveTo(tx, 'pending_receiver', 2_000, 'Payment received');
    expect(tx.message).toBe('Payment received');
    expect(tx.history.at(-1)).toEqual({ status: 'pending_receiver', at: 2_000, message: 'Payment received' });
    moveTo(tx, 'completed', 3_000);
    expect(tx.message).toBeNull();
  });

  it('does nothing when the status is unchanged', () => {
    const tx = makeTransaction();
    expect(moveTo(tx, 'pending_sender', 5_000)).toBe(false);
    expect(tx.history).toHaveLength(1);
  });

  it('refuses to go backwards or leave a final status', () => {
    const tx = makeTransaction({ status: 'pending_receiver' });
    expect(() => moveTo(tx, 'pending_sender', 1)).toThrow(IllegalTransition);
    const done = makeTransaction({ status: 'completed' });
    expect(() => moveTo(done, 'error', 1)).toThrow(/from completed to error/);
  });
});

describe('the status graph', () => {
  it('has no way out of a final status, and every other status can end', () => {
    for (const [status, next] of Object.entries(NEXT)) {
      const s = status as keyof typeof NEXT;
      if (isFinal(s)) expect(next).toEqual([]);
      else expect(next.some((n) => FINAL_STATUSES.includes(n))).toBe(true);
    }
  });
});
