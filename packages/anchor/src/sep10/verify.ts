import { Keypair, MuxedAccount, StrKey, WebAuth } from '@stellar/stellar-sdk';
import type { AnchorConfig } from '../config.ts';

export type VerifyResult =
  | { ok: true; account: string; memo: string | null; challengeHash: string }
  | { ok: false; error: string };

/**
 * Checks a signed SEP-10 challenge: built and signed by this anchor, not expired,
 * for this home domain, and signed by the client's master key.
 *
 * Prova checks the master key only. Accounts that sign with other signers or
 * thresholds (a real anchor would load them from Horizon) are a later addition.
 */
export function verifyChallenge(config: AnchorConfig, transaction: string | undefined): VerifyResult {
  if (!transaction) return { ok: false, error: 'transaction is required' };
  const serverAccount = Keypair.fromSecret(config.signingSecret).publicKey();
  try {
    const { tx, clientAccountID, memo } = WebAuth.readChallengeTx(
      transaction,
      serverAccount,
      config.networkPassphrase,
      config.homeDomain,
      config.homeDomain,
    );
    const signer = StrKey.isValidMed25519PublicKey(clientAccountID)
      ? MuxedAccount.fromAddress(clientAccountID, '0').baseAccount().accountId()
      : clientAccountID;
    WebAuth.verifyChallengeTxSigners(
      transaction,
      serverAccount,
      config.networkPassphrase,
      [signer],
      config.homeDomain,
      config.homeDomain,
    );
    return { ok: true, account: clientAccountID, memo, challengeHash: tx.hash().toString('hex') };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Challenge rejected: ${message}` };
  }
}
