import type { Keypair } from '@stellar/stellar-sdk';
import { verifySigned } from '../sign/signature.ts';
import type { HorizonOptions } from './horizon.ts';
import { stampDigest, type ReportStamp } from './stamp.ts';

/** Why a report couldn't be stamped. */
export class StampError extends Error {}

/**
 * Stamps a signed report or kept run on testnet and returns it with the stamp
 * in it. Only a report whose signature holds is stamped, and what is stamped
 * is the signature's digest, so the stamp vouches for exactly what was signed.
 */
export async function stampSigned<T extends object>(
  signed: T,
  key: Keypair,
  o: HorizonOptions = {},
): Promise<T & { stamp: ReportStamp }> {
  const v = verifySigned(signed);
  if (!v.ok) throw new StampError(`Only a signed report can be stamped: ${v.message}`);
  return { ...signed, stamp: await stampDigest(v.digest, key, o) };
}
