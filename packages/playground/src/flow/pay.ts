import { parseUnits } from '@prova/checks/units';
import type { RecordingClient } from './exchange.ts';
import { anchorError, done, failed, type StepResult } from './result.ts';
import type { Session } from './session.ts';

interface PaymentRecord {
  outcome: 'matched' | 'mismatched' | 'unmatched' | 'late';
  reason: string;
  payment: { amount: string; memo: string | null; transactionHash: string };
}

/** The amount the simulated payment carries: exact, or one stroop short to see a mismatch. */
export function paymentAmount(amount: string, how: Session['options']['payment']): string {
  if (how !== 'short') return amount;
  const units = parseUnits(amount);
  return units === null || units <= 1n ? amount : formatUnits(units - 1n);
}

function formatUnits(units: bigint): string {
  const whole = units / 10_000_000n;
  const frac = (units % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

/**
 * Pays the transaction the way Horizon would report it, through Prova's
 * /_prova/payments: no wallet, no funds. The options can short the amount or
 * drop the memo to watch the anchor refuse to match it.
 */
export async function pay(session: Session, client: RecordingClient): Promise<StepResult> {
  if (!session.transfer) return failed('Open the transaction first');
  const how = session.options.payment;
  const body: Record<string, string> = {
    amount: paymentAmount(session.options.amount, how),
    to: session.transfer.account,
  };
  if (how !== 'no-memo') {
    body.memo = session.transfer.memo;
    body.memo_type = session.transfer.memoType;
  }
  const res = await client.call<PaymentRecord>('pay', 'POST', '/_prova/payments', { body });
  if (!res.ok)
    return failed(
      anchorError(res.status, res.body),
      'Is this a Prova anchor? /_prova/payments is Prova’s own.',
    );
  const r = res.body;
  if (r.outcome === 'matched')
    return done(`Payment of ${r.payment.amount} USDC matched by memo ${r.payment.memo}`);
  return failed(
    `The anchor could not use the payment: ${r.reason}`,
    'That is the point of this option: see how your app shows it.',
  );
}
