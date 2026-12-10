import type { RecordingClient } from './exchange.ts';
import { anchorError, done, failed, type StepResult } from './result.ts';
import type { Session } from './session.ts';
import { FINAL_STATUSES } from './steps.ts';
import { pathOf } from './toml.ts';

export interface WatchOptions {
  /** How many times to ask before giving up. */
  attempts?: number;
  /** Wait between two asks. Tests pass one that moves a fake clock. */
  sleep?: (ms: number) => Promise<void>;
  intervalMs?: number;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** SEP-31: polls the transaction until it reaches a final status, keeping every status it passes. */
export async function watch(
  session: Session,
  client: RecordingClient,
  o: WatchOptions = {},
): Promise<StepResult> {
  if (!session.anchor || !session.token || !session.transfer) return failed('Open the transaction first');
  const path = `${pathOf(session.anchor.directPaymentServer)}/transactions/${encodeURIComponent(session.transfer.id)}`;
  const attempts = o.attempts ?? 30;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await (o.sleep ?? wait)(o.intervalMs ?? 1000);
    const res = await client.call<{
      transaction?: {
        status: string;
        status_message?: string;
        amount_out?: string;
        amount_out_asset?: string;
      };
    }>('watch', 'GET', path, { token: session.token });
    const tx = res.body.transaction;
    if (!res.ok || !tx) return failed(anchorError(res.status, res.body));
    if (session.statuses.at(-1) !== tx.status) session.statuses.push(tx.status);
    session.statusMessage = tx.status_message ?? null;
    if (FINAL_STATUSES.includes(tx.status)) {
      if (tx.status === 'completed') {
        const code = tx.amount_out_asset?.split(':').at(-1) ?? '';
        return done(`completed: the receiver got ${tx.amount_out} ${code}`);
      }
      return failed(`The transaction ended ${tx.status}`, tx.status_message ?? undefined);
    }
  }
  return failed(
    `Still ${session.statuses.at(-1)} after ${attempts} checks`,
    'Payouts can take a while: watch again, or check PROVA_DELIVERY_SECONDS.',
  );
}
