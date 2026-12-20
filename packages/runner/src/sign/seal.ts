import type { RunSeal, StoredRun } from '../runs/types.ts';
import { verifySigned } from './signature.ts';

/** Checks a stored run's signature, for a list to show. */
export function sealOf(run: StoredRun): RunSeal {
  const v = verifySigned(run);
  const s = run.stamp;
  // A stamp counts only for the digest that was signed: one for another version means nothing here.
  const stamp =
    v.ok && s && s.digest === v.digest
      ? { stamp: { txHash: s.txHash, ledger: s.ledger, explorer: s.explorer } }
      : {};
  if (v.ok) return { state: 'signed', signer: v.signer, message: `Signed by ${v.signer}`, ...stamp };
  // A run is never checked against an expected signer here: that's for `prova verify --signer`.
  const state = v.problem === 'other-signer' ? 'signed' : v.problem;
  return { state, signer: v.signer ?? null, message: v.message };
}
