import { Networks, StrKey } from '@stellar/stellar-sdk';

/** Everything the mock anchor needs to run, read once from the environment. */
export interface AnchorConfig {
  port: number;
  /** Base URL clients reach the anchor on, e.g. https://acme.useprova.dev */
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
  /** SEP-38: how long a firm quote lasts. */
  quoteTtlSeconds: number;
  /** SEP-38: the fee, in basis points of the sell amount, charged in the sell asset. */
  quoteFeeBps: number;
  /** SEP-38: issuer of the USDC Prova quotes. Defaults to Circle's testnet USDC. */
  usdcIssuer: string;
  /** SEP-38: fiat units per 1 USD, by ISO 4217 code. USD is always 1. */
  fiatRates: Record<string, string>;
}

/** Circle's USDC issuer on the Stellar testnet. */
export const TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

const DEFAULT_FIAT_RATES: Record<string, string> = { USD: '1', PHP: '58.25', MXN: '18.40' };

/** Reads `PHP:58.25,MXN:18.40` into rates. Codes must be ISO 4217, rates positive decimals. */
function fiatRates(env: Env, problems: string[]): Record<string, string> {
  const raw = env.PROVA_FIAT_RATES;
  if (raw === undefined || raw.trim() === '') return { ...DEFAULT_FIAT_RATES };
  const rates: Record<string, string> = { USD: '1' };
  for (const pair of raw.split(',')) {
    const match = /^\s*([A-Z]{3})\s*[:=]\s*(\d+(?:\.\d+)?)\s*$/.exec(pair);
    if (!match || Number(match[2]) <= 0) {
      problems.push(`PROVA_FIAT_RATES must look like "PHP:58.25,MXN:18.40", got "${pair.trim()}"`);
      continue;
    }
    rates[match[1]!] = match[2]!;
  }
  if (rates.USD !== '1') problems.push('PROVA_FIAT_RATES cannot change USD: rates are per 1 USD');
  return rates;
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

  const quoteTtlSeconds = positiveInt(env, 'PROVA_QUOTE_TTL_SECONDS', 5 * 60, problems);
  const quoteFeeBps = wholeNumber(env, 'PROVA_QUOTE_FEE_BPS', 50, problems);
  if (quoteFeeBps >= 10_000) problems.push(`PROVA_QUOTE_FEE_BPS must be below 10000, got ${quoteFeeBps}`);
  const usdcIssuer = env.PROVA_USDC_ISSUER || TESTNET_USDC_ISSUER;
  if (!StrKey.isValidEd25519PublicKey(usdcIssuer)) {
    problems.push(`PROVA_USDC_ISSUER must be a Stellar account (G...), got "${usdcIssuer}"`);
  }
  const rates = fiatRates(env, problems);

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
    quoteTtlSeconds,
    quoteFeeBps,
    usdcIssuer,
    fiatRates: rates,
  };
}
