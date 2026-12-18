import { Keypair, Networks, StrKey } from '@stellar/stellar-sdk';

/** Everything the mock anchor needs to run, read once from the environment. */
export interface AnchorConfig {
  port: number;
  /** Base URL clients reach the anchor on, e.g. https://acme.useprova.dev */
  publicUrl: string;
  /** The SEP-10 home domain in every challenge. Defaults to publicUrl's host. */
  homeDomain: string;
  /** Host part of publicUrl: the SEP-10 web auth domain, where WEB_AUTH_ENDPOINT lives. */
  webAuthDomain: string;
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
  /** SEP-31: the account senders pay into (G...). Defaults to the signing key's account. */
  receivingAccount: string;
  /** SEP-31: smallest and largest `amount` accepted, in USDC. */
  sep31MinAmount: string;
  sep31MaxAmount: string;
  /** SEP-31: seconds a paid transaction stays pending_receiver before it completes. 0 completes at once. */
  deliverySeconds: number;
  /** Horizon to watch for payments into the receiving account. */
  horizonUrl: string;
  /** Whether the server polls Horizon for payments. Off, payments only arrive through POST /_prova/payments. */
  watchPayments: boolean;
}

/** Horizon for the Stellar testnet. */
export const TESTNET_HORIZON_URL = 'https://horizon-testnet.stellar.org';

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

/** A positive amount with at most 7 decimals, as Stellar amounts are. */
function amount(env: Env, key: string, fallback: string, problems: string[]): string {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+(\.\d{1,7})?$/.test(raw) || Number(raw) <= 0) {
    problems.push(`${key} must be a positive amount with at most 7 decimals, got "${raw}"`);
    return fallback;
  }
  return raw;
}

function flag(env: Env, key: string, fallback: boolean, problems: string[]): boolean {
  const raw = env[key]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  problems.push(`${key} must be true or false, got "${env[key]}"`);
  return fallback;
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
  let webAuthDomain = '';
  try {
    webAuthDomain = new URL(publicUrl).host;
  } catch {
    problems.push(`PROVA_PUBLIC_URL must be an absolute URL, got "${publicUrl}"`);
  }

  // Standing in for another anchor (the extension can route a tab here): wallets check the challenge names it.
  const homeDomain = env.PROVA_HOME_DOMAIN?.trim() || webAuthDomain;
  if (/[/\s]/.test(homeDomain)) {
    problems.push(`PROVA_HOME_DOMAIN must be a bare domain like anchor.example.com, got "${homeDomain}"`);
  }

  const networkPassphrase = env.PROVA_NETWORK_PASSPHRASE ?? Networks.TESTNET;
  if (networkPassphrase === Networks.PUBLIC) {
    problems.push('PROVA_NETWORK_PASSPHRASE is the public network. Prova only runs on test networks.');
  }

  const signingSecret = env.PROVA_SIGNING_SECRET ?? '';
  if (!StrKey.isValidEd25519SecretSeed(signingSecret)) {
    problems.push('PROVA_SIGNING_SECRET must be a Stellar secret seed (S...). Run `prova keys` to make one.');
  }

  const jwtSecret = env.PROVA_JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    problems.push('PROVA_JWT_SECRET must be at least 32 characters. Run `prova keys` to make one.');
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

  let receivingAccount = env.PROVA_RECEIVING_ACCOUNT ?? '';
  if (receivingAccount === '') {
    receivingAccount = StrKey.isValidEd25519SecretSeed(signingSecret)
      ? Keypair.fromSecret(signingSecret).publicKey()
      : '';
  } else if (!StrKey.isValidEd25519PublicKey(receivingAccount)) {
    problems.push(`PROVA_RECEIVING_ACCOUNT must be a Stellar account (G...), got "${receivingAccount}"`);
  }
  const sep31MinAmount = amount(env, 'PROVA_SEP31_MIN_AMOUNT', '1', problems);
  const sep31MaxAmount = amount(env, 'PROVA_SEP31_MAX_AMOUNT', '10000', problems);
  if (Number(sep31MinAmount) > Number(sep31MaxAmount)) {
    problems.push(
      `PROVA_SEP31_MIN_AMOUNT (${sep31MinAmount}) is above PROVA_SEP31_MAX_AMOUNT (${sep31MaxAmount})`,
    );
  }
  const deliverySeconds = wholeNumber(env, 'PROVA_DELIVERY_SECONDS', 0, problems);
  const horizonUrl = (env.PROVA_HORIZON_URL || TESTNET_HORIZON_URL).replace(/\/+$/, '');
  try {
    new URL(horizonUrl);
  } catch {
    problems.push(`PROVA_HORIZON_URL must be an absolute URL, got "${horizonUrl}"`);
  }
  const watchPayments = flag(env, 'PROVA_WATCH_PAYMENTS', false, problems);

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    port,
    publicUrl,
    homeDomain,
    webAuthDomain,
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
    receivingAccount,
    sep31MinAmount,
    sep31MaxAmount,
    deliverySeconds,
    horizonUrl,
    watchPayments,
  };
}
