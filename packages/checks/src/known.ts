import { readTomlTop } from './toml.ts';
import type { SepCall } from './call.ts';
import { endpointsOf, type Endpoints } from './sep.ts';
import { field, lastSegment, str } from './read.ts';
import { readChallenge } from './stellar.ts';

export const TESTNET = 'Test SDF Network ; September 2015';
export const PUBLIC_NETWORK = 'Public Global Stellar Network ; September 2015';

/** SEP-31 statuses nothing follows. */
export const FINAL_STATUSES = ['completed', 'refunded', 'expired', 'error'];

/** SEP-24 and SEP-6 statuses nothing follows. */
export const TRANSFER_FINAL_STATUSES = [...FINAL_STATUSES, 'no_market', 'too_small', 'too_large'];

/** What a transfer server's GET /info says of one asset, one way. */
export interface KnownTransferAsset {
  enabled: boolean;
  min: number | null;
  max: number | null;
}

/** What a SEP-24 or SEP-6 server said so far. */
export interface KnownTransferServer {
  /** By "deposit:USDC" or "withdraw:USDC". */
  assets: Map<string, KnownTransferAsset>;
  /** The fields the last non_interactive_customer_info_needed asked for (SEP-6). */
  needs: string[];
}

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
  /** SEP-24 and SEP-6, each on its own. */
  transfers: Record<'SEP-24' | 'SEP-6', KnownTransferServer> = {
    'SEP-24': { assets: new Map(), needs: [] },
    'SEP-6': { assets: new Map(), needs: [] },
  };
  /** SEP-24 and SEP-6 transfer statuses, by id. */
  transferStatus = new Map<string, string>();
  /** SEP-9 fields sent through SEP-12 in this tab. */
  sentFields = new Set<string>();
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
  const transferSep = call.sep === 'SEP-24' || call.sep === 'SEP-6' ? call.sep : null;
  if (transferSep && call.status === 403) {
    const type = str(call.responseBody, 'type');
    if (type === 'authentication_required' && token) known.refusedTokens.add(token);
    if (type === 'non_interactive_customer_info_needed') {
      const fields = field(call.responseBody, 'fields');
      known.transfers[transferSep].needs = Array.isArray(fields)
        ? fields.filter((f) => typeof f === 'string')
        : [];
    }
  }
  if (!ok(call)) return;
  if (transferSep) {
    learnTransfer(known, call, transferSep);
    return;
  }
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

function learnTransfer(known: Known, call: SepCall, sep: 'SEP-24' | 'SEP-6'): void {
  const server = known.transfers[sep];
  if (call.route === 'info') {
    for (const way of ['deposit', 'withdraw'] as const) {
      const assets = field(call.responseBody, way);
      if (typeof assets !== 'object' || assets === null) continue;
      for (const [code, spec] of Object.entries(assets)) {
        const num = (key: string) => {
          const v = field(spec, key);
          return typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : null;
        };
        server.assets.set(`${way}:${code}`, {
          enabled: field(spec, 'enabled') === true,
          min: num('min_amount'),
          max: num('max_amount'),
        });
      }
    }
  }
  if (call.route === 'deposit' || call.route === 'withdraw') {
    server.needs = [];
    const id = str(call.responseBody, 'id');
    if (id && call.route === 'withdraw')
      known.transactions.set(id, {
        id,
        account: str(call.responseBody, 'account_id') ?? null,
        memo: str(call.responseBody, 'memo') ?? null,
        memoType: str(call.responseBody, 'memo_type') ?? null,
        amount: new URL(call.url).searchParams.get('amount'),
        status: null,
      });
  }
  if (call.route === 'transaction' && call.method === 'GET') {
    const tx = field(call.responseBody, 'transaction');
    const id = str(tx, 'id');
    if (!id) return;
    const status = str(tx, 'status');
    if (status) known.transferStatus.set(id, status);
    // A withdrawal is paid like a SEP-31 transaction: its memo and amount are what a payment is held to.
    const memo = str(tx, 'withdraw_memo');
    if (memo)
      known.transactions.set(id, {
        id,
        account: str(tx, 'withdraw_anchor_account') ?? null,
        memo,
        memoType: str(tx, 'withdraw_memo_type') ?? null,
        amount: str(tx, 'amount_in') ?? null,
        status: status ?? null,
      });
  }
}

function learnCustomer(known: Known, call: SepCall): void {
  if (call.method === 'PUT' && typeof call.requestBody === 'object' && call.requestBody !== null)
    for (const name of Object.keys(call.requestBody)) known.sentFields.add(name);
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
