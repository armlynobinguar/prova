import { Horizon, HorizonError, type HorizonOptions } from './horizon.ts';
import type { ReportStamp } from './stamp.ts';
import { memoHex } from './transaction.ts';

export type StampCheck =
  | { ok: true; ledger: number; closedAt: string; txHash: string; account: string }
  | {
      ok: false;
      /** `malformed`: not a stamp Prova can read. `missing`: no such transaction on testnet.
       * `other-digest`: it stamps something else. `failed`: the transaction failed.
       * `unreachable`: Horizon couldn't be asked. */
      problem: 'malformed' | 'missing' | 'other-digest' | 'failed' | 'unreachable';
      message: string;
    };

/** A stamp as a file holds it, or null when it isn't one. */
export function readStamp(value: unknown): ReportStamp | null {
  const s = value as Partial<ReportStamp> | null;
  if (typeof s !== 'object' || s === null) return null;
  if (s.scheme !== 'prova-stamp-v1' || s.network !== 'testnet') return null;
  if (typeof s.txHash !== 'string' || !/^[0-9a-f]{64}$/.test(s.txHash)) return null;
  if (typeof s.digest !== 'string' || !/^[0-9a-f]{64}$/.test(s.digest)) return null;
  return s as ReportStamp;
}

/**
 * Asks testnet whether `stamp` is real and stamps `digest`: the transaction
 * exists, succeeded and carries exactly that digest as its memo. What the
 * file says about the ledger, the account or the time isn't trusted: the
 * answer comes from Horizon.
 */
export async function checkStamp(
  stamp: unknown,
  digest: string,
  o: HorizonOptions = {},
): Promise<StampCheck> {
  const s = readStamp(stamp);
  if (!s)
    return {
      ok: false,
      problem: 'malformed',
      message: 'The stamp isn’t one Prova can read (prova-stamp-v1)',
    };
  if (s.digest !== digest)
    return { ok: false, problem: 'other-digest', message: 'The stamp is for another version of this report' };
  let tx;
  try {
    tx = await new Horizon(o).transaction(s.txHash);
  } catch (e) {
    if (!(e instanceof HorizonError)) throw e;
    return { ok: false, problem: 'unreachable', message: e.message };
  }
  if (!tx) return { ok: false, problem: 'missing', message: `Testnet has no transaction ${s.txHash}` };
  if (!tx.successful) return { ok: false, problem: 'failed', message: `Transaction ${s.txHash} failed` };
  if (tx.memoType !== 'hash' || !tx.memo || memoHex(tx.memo) !== digest)
    return { ok: false, problem: 'other-digest', message: `Transaction ${s.txHash} stamps something else` };
  return { ok: true, ledger: tx.ledger, closedAt: tx.createdAt, txHash: tx.hash, account: tx.sourceAccount };
}
