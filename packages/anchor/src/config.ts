import { Networks, StrKey } from '@stellar/stellar-sdk';

/** Everything the mock anchor needs to run, read once from the environment. */
export interface AnchorConfig {
  port: number;
  /** Base URL clients reach the anchor on, e.g. https://acme.prova.tools */
  publicUrl: string;
  /** Host part of publicUrl. Used as the SEP-10 home domain and web auth domain. */
  homeDomain: string;
  networkPassphrase: string;
  /** Secret seed of the SEP-10 signing key (S...). Never logged. */
  signingSecret: string;
  /** HMAC secret for the JWTs SEP-10 issues. */
  jwtSecret: string;
  jwtTtlSeconds: number;
  challengeTtlSeconds: number;
  /** SEP-12: seconds a complete customer stays PROCESSING. 0 decides at once. */
  kycProcessingSeconds: number;
  /** SEP-12: where complete customers end up, unless a scenario says otherwise. */
  kycOutcome: 'ACCEPTED' | 'REJECTED';
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid Prova configuration:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

function positiveInt(env: Env, key: string, fallback: number, problems: string[]): number {
  return wholeNumber(env, key, fallback, problems, 1);
}

function wholeNumber(env: Env, key: string, fallback: number, problems: string[], min = 0): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) {
    problems.push(`${key} must be a ${min > 0 ? 'positive' : 'non-negative'} whole number, got "${raw}"`);
    return fallback;
  }
  return n;
}

/**
 * Reads the anchor's configuration. Collects every problem before failing, so a
 * misconfigured deploy reports all of them at once.
 *
 * Prova only ever runs against test networks: the public network passphrase is refused.
 */
export function loadConfig(env: Env = process.env): AnchorConfig {
  const problems: string[] = [];

  const port = positiveInt(env, 'PORT', 8080, problems);
  const publicUrl = (env.PROVA_PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
  let homeDomain = '';
  try {
    homeDomain = new URL(publicUrl).host;
  } catch {
    problems.push(`PROVA_PUBLIC_URL must be an absolute URL, got "${publicUrl}"`);
  }

  const networkPassphrase = env.PROVA_NETWORK_PASSPHRASE ?? Networks.TESTNET;
  if (networkPassphrase === Networks.PUBLIC) {
    problems.push('PROVA_NETWORK_PASSPHRASE is the public network. Prova only runs on test networks.');
  }

  const signingSecret = env.PROVA_SIGNING_SECRET ?? '';
  if (!StrKey.isValidEd25519SecretSeed(signingSecret)) {
    problems.push('PROVA_SIGNING_SECRET must be a Stellar secret seed (S...). Run `pnpm keys` to make one.');
  }

  const jwtSecret = env.PROVA_JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    problems.push('PROVA_JWT_SECRET must be at least 32 characters. Run `pnpm keys` to make one.');
  }

  const jwtTtlSeconds = positiveInt(env, 'PROVA_JWT_TTL_SECONDS', 24 * 60 * 60, problems);
  const challengeTtlSeconds = positiveInt(env, 'PROVA_CHALLENGE_TTL_SECONDS', 15 * 60, problems);

  const kycProcessingSeconds = wholeNumber(env, 'PROVA_KYC_PROCESSING_SECONDS', 0, problems);
  const kycOutcome = env.PROVA_KYC_OUTCOME || 'ACCEPTED';
  if (kycOutcome !== 'ACCEPTED' && kycOutcome !== 'REJECTED') {
    problems.push(`PROVA_KYC_OUTCOME must be ACCEPTED or REJECTED, got "${kycOutcome}"`);
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    port,
    publicUrl,
    homeDomain,
    networkPassphrase,
    signingSecret,
    jwtSecret,
    jwtTtlSeconds,
    challengeTtlSeconds,
    kycProcessingSeconds,
    kycOutcome: kycOutcome as AnchorConfig['kycOutcome'],
  };
}
