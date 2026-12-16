import { Keypair, Networks, StrKey, WebAuth } from '@stellar/stellar-sdk';
import type { AnchorConfig } from '../config.ts';
import { defaultAuthRules, type AuthRules } from './rules.ts';

export interface ChallengeRequest {
  account: string | undefined;
  memo: string | undefined;
  homeDomain: string | undefined;
}

let impostor: Keypair | null = null;

/** The key "wrong signing key" challenges are signed with: one per process, never in stellar.toml. */
export function impostorKey(): Keypair {
  impostor ??= Keypair.random();
  return impostor;
}

export type ChallengeResult =
  { ok: true; transaction: string; networkPassphrase: string } | { ok: false; error: string };

/**
 * Builds a SEP-10 challenge for a classic account (G...). Muxed accounts (M...)
 * carry their own memo, so a separate memo is refused for them. Contract
 * accounts (C...) use SEP-45, which Prova does not serve yet.
 */
export function buildChallenge(
  config: AnchorConfig,
  req: ChallengeRequest,
  rules: Pick<AuthRules, 'challengeNetwork' | 'wrongSigningKey'> = defaultAuthRules(),
): ChallengeResult {
  const { account, memo, homeDomain } = req;
  if (!account) return { ok: false, error: 'account is required' };
  if (StrKey.isValidContract(account)) {
    return { ok: false, error: 'Contract accounts authenticate with SEP-45, which Prova does not serve yet' };
  }
  const muxed = StrKey.isValidMed25519PublicKey(account);
  if (!muxed && !StrKey.isValidEd25519PublicKey(account)) {
    return { ok: false, error: 'account must be a valid Stellar account (G... or M...)' };
  }
  if (memo !== undefined) {
    if (muxed) return { ok: false, error: 'memo cannot be used with a muxed account' };
    if (!/^\d+$/.test(memo)) return { ok: false, error: 'memo must be a positive integer (an ID memo)' };
  }
  if (homeDomain !== undefined && homeDomain !== config.homeDomain) {
    return { ok: false, error: `home_domain must be ${config.homeDomain}` };
  }

  // A scenario can build the challenge for another test network. The response
  // still names the anchor's network, as a misconfigured anchor would.
  const network = rules.challengeNetwork ?? config.networkPassphrase;
  if (network === Networks.PUBLIC) {
    return { ok: false, error: 'Prova never builds challenges for the public network' };
  }
  const signer = rules.wrongSigningKey ? impostorKey() : Keypair.fromSecret(config.signingSecret);
  const transaction = WebAuth.buildChallengeTx(
    signer,
    account,
    config.homeDomain,
    config.challengeTtlSeconds,
    network,
    config.webAuthDomain,
    memo ?? null,
  );
  return { ok: true, transaction, networkPassphrase: config.networkPassphrase };
}
