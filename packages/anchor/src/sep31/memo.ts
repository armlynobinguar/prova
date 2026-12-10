import { randomBytes } from 'node:crypto';

/** Largest value a Stellar ID memo holds (uint64). */
const MAX_ID = 2n ** 64n - 1n;

/**
 * A fresh ID memo for a transaction: a random uint64 as a decimal string, never
 * one already `taken`. Random rather than counting, so restarts never reuse a
 * memo a sender may still pay to.
 */
export function newIdMemo(taken: (memo: string) => boolean, random = () => randomBytes(8)): string {
  for (let i = 0; i < 16; i++) {
    const n = BigInt(`0x${random().toString('hex')}`);
    // 0 is a valid memo but reads like "no memo" in many wallets.
    if (n === 0n || n > MAX_ID) continue;
    const memo = n.toString();
    if (!taken(memo)) return memo;
  }
  throw new Error('Could not find a free ID memo');
}

/** Whether a string is a valid ID memo: digits only, within uint64. */
export function isIdMemo(value: string): boolean {
  return /^\d{1,20}$/.test(value) && BigInt(value) <= MAX_ID;
}
