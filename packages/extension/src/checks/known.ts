import { readTomlTop } from '@prova/playground/toml';
import type { SepCall } from '../shared/call.ts';
import { endpointsOf, type Endpoints } from '../shared/sep.ts';
import { field, lastSegment, str } from './read.ts';
import { readChallenge } from './stellar.ts';

export const TESTNET = 'Test SDF Network ; September 2015';
export const PUBLIC_NETWORK = 'Public Global Stellar Network ; September 2015';

/** SEP-31 statuses nothing follows. */
export const FINAL_STATUSES = ['completed', 'refunded', 'expired', 'error'];

export interface Toml {
  host: string;
  endpoints: Endpoints;
  signingKey: string | null;
  passphrase: string | null;
}

export interface KnownCustomer {
  status: string | null;
  /** Fields the anchor still asks for, optional ones left out. */
  needs: string[];
}

export interface KnownQuote {
  /** Milliseconds since epoch, or null when expires_at was unreadable. */
  expiresAt: number | null;
  sellAmount: string | null;
  /** The transaction it was spent on. */
  usedBy: string | null;
}

export interface KnownTransaction {
  id: string;
  account: string | null;
  memo: string | null;
  memoType: string | null;
  /** What the payment must carry: the request's amount, or amount_in once the anchor said it. */
  amount: string | null;
  status: string | null;
}

/** What a tab has learned from its calls so far. Each check reads this; only `learn` changes it. */
export class Known {
  tomls: Toml[] = [];
  /** Hashes of challenges already exchanged for a token. */
  spentChallenges = new Set<string>();
  /** Tokens the anchor refused, by `tokenKey`. */
  refusedTokens = new Set<string>();
  customers = new Map<string, KnownCustomer>();
  quotes = new Map<string, KnownQuote>();
  transactions = new Map<string, KnownTransaction>();
  /** The last time each request was made, by `requestKey`. */
  last = new Map<string, { at: number; ms: number; status: number }>();

  /** The stellar.toml that speaks for a call: one naming its endpoint's host, or served from it. */
  tomlFor(call: SepCall): Toml | null {
    const { host } = new URL(call.url);
    return (
      this.tomls.find((t) => Object.values(t.endpoints).some((e) => hostOf(e as string) === host)) ??
      this.tomls.find((t) => t.host === host) ??
      null
    );
  }
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : null);

/** Tells two tokens apart without keeping either. */
export const tokenKey = (call: SepCall) => (call.claims ? JSON.stringify(call.claims) : null);

/** The same request again: method, path and query. */
export const requestKey = (call: SepCall) => `${call.method} ${call.url}`;

const ok = (call: SepCall) => call.status >= 200 && call.status < 300;

/** Adds what a call taught us. Runs after the call was judged. */
export function learn(known: Known, call: SepCall): void {
  known.last.set(requestKey(call), { at: call.at, ms: call.ms, status: call.status });
  const token = tokenKey(call);
  if (token && (call.status === 401 || (call.status === 403 && call.sep === 'SEP-38')))
    known.refusedTokens.add(token);
  if (!ok(call)) return;
  if (call.route === 'toml') learnToml(known, call);
  if (call.route === 'auth' && call.method === 'POST') learnAuth(known, call);
  if (call.route === 'customer') learnCustomer(known, call);
  if (call.route === 'quote') learnQuote(known, call);
  if (call.route === 'transactions' && call.method === 'POST') learnTransaction(known, call);
  if (call.route === 'transaction' && call.method === 'GET') learnStatus(known, call);
}

function learnToml(known: Known, call: SepCall): void {
  if (typeof call.responseBody !== 'string') return;
  const top = readTomlTop(call.responseBody);
  const { host } = new URL(call.url);
  const toml = {
    host,
    endpoints: endpointsOf(top),
    signingKey: top.SIGNING_KEY ?? null,
    passphrase: top.NETWORK_PASSPHRASE ?? null,
  };
  known.tomls = [toml, ...known.tomls.filter((t) => t.host !== host)];
}

/** The network a challenge is read on: the one stellar.toml names, else testnet. */
export const passphraseFor = (known: Known, call: SepCall) => known.tomlFor(call)?.passphrase ?? TESTNET;

/** Only an accepted challenge is spent: one that was refused, or got no answer, may be sent again. */
function learnAuth(known: Known, call: SepCall): void {
  const xdr = str(call.requestBody, 'transaction');
  const challenge = xdr ? readChallenge(xdr, passphraseFor(known, call), null) : null;
  if (challenge) known.spentChallenges.add(challenge.hash);
}

function learnCustomer(known: Known, call: SepCall): void {
  const id = str(call.responseBody, 'id') ?? new URL(call.url).searchParams.get('id');
  if (!id) return;
  if (call.method === 'PUT') {
    // New fields make the last status stale until the app asks again.
    known.customers.set(id, { status: null, needs: [] });
    return;
  }
  if (call.method !== 'GET') return;
  const wanted = field(call.responseBody, 'fields');
  const needs =
    typeof wanted === 'object' && wanted !== null
      ? Object.entries(wanted)
          .filter(([, spec]) => field(spec, 'optional') !== true)
          .map(([name]) => name)
      : [];
  known.customers.set(id, { status: str(call.responseBody, 'status') ?? null, needs });
}

function learnQuote(known: Known, call: SepCall): void {
  const id = str(call.responseBody, 'id');
  if (!id) return;
  const expires = Date.parse(str(call.responseBody, 'expires_at') ?? '');
  known.quotes.set(id, {
    expiresAt: Number.isNaN(expires) ? null : expires,
    sellAmount: str(call.responseBody, 'sell_amount') ?? null,
    usedBy: known.quotes.get(id)?.usedBy ?? null,
  });
}

function learnTransaction(known: Known, call: SepCall): void {
  const id = str(call.responseBody, 'id');
  if (!id) return;
  known.transactions.set(id, {
    id,
    account: str(call.responseBody, 'stellar_account_id') ?? null,
    memo: str(call.responseBody, 'stellar_memo') ?? null,
    memoType: str(call.responseBody, 'stellar_memo_type') ?? null,
    amount: str(call.requestBody, 'amount') ?? null,
    status: null,
  });
  const quote = known.quotes.get(str(call.requestBody, 'quote_id') ?? '');
  if (quote) quote.usedBy = id;
}

function learnStatus(known: Known, call: SepCall): void {
  const tx = field(call.responseBody, 'transaction');
  const id = lastSegment(call.url);
  const before = known.transactions.get(id);
  known.transactions.set(id, {
    id,
    account: str(tx, 'stellar_account_id') ?? before?.account ?? null,
    memo: str(tx, 'stellar_memo') ?? before?.memo ?? null,
    memoType: str(tx, 'stellar_memo_type') ?? before?.memoType ?? null,
    amount: str(tx, 'amount_in') ?? before?.amount ?? null,
    status: str(tx, 'status') ?? before?.status ?? null,
  });
}
