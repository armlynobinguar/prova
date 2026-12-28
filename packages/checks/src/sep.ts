/** The SEPs Prova checks, in the order a SEP-31 transfer meets them, then deposits and withdrawals. */
export const SEPS = ['SEP-1', 'SEP-10', 'SEP-12', 'SEP-38', 'SEP-31', 'SEP-24', 'SEP-6'] as const;
export type Sep = (typeof SEPS)[number];

/** Which endpoint of a SEP a call hit, whatever path the anchor serves it on. */
export type Route =
  | 'toml'
  | 'auth'
  | 'customer'
  | 'customer/callback'
  | 'customer/verification'
  | 'info'
  | 'prices'
  | 'price'
  | 'quote'
  | 'transactions'
  | 'transaction'
  | 'transaction/callback'
  | 'payment'
  /** SEP-24: POST /transactions/deposit/interactive or /transactions/withdraw/interactive. */
  | 'interactive'
  /** SEP-24: the anchor's own page in the popup. */
  | 'interactive/page'
  /** SEP-6: GET /deposit and GET /withdraw. */
  | 'deposit'
  | 'withdraw'
  | 'other';

export interface SepRoute {
  sep: Sep;
  route: Route;
}

/** The endpoints a stellar.toml names. Anchors choose their own paths, so this beats guessing. */
export interface Endpoints {
  auth?: string;
  kyc?: string;
  quotes?: string;
  payments?: string;
  /** TRANSFER_SERVER: SEP-6. */
  transfer?: string;
  /** TRANSFER_SERVER_SEP0024. */
  interactive?: string;
}

export const TOML_PATH = '/.well-known/stellar.toml';

/** The endpoints in the top-level keys of a stellar.toml, without trailing slashes. */
export function endpointsOf(top: Record<string, string>): Endpoints {
  const out: Endpoints = {};
  const take = (key: keyof Endpoints, name: string) => {
    const value = top[name]?.replace(/\/+$/, '');
    if (value) out[key] = value;
  };
  take('auth', 'WEB_AUTH_ENDPOINT');
  take('kyc', 'KYC_SERVER');
  take('quotes', 'ANCHOR_QUOTE_SERVER');
  take('payments', 'DIRECT_PAYMENT_SERVER');
  take('transfer', 'TRANSFER_SERVER');
  take('interactive', 'TRANSFER_SERVER_SEP0024');
  return out;
}

const trimmed = (path: string) => path.replace(/\/+$/, '');

function sep12Route(rest: string): Route {
  if (rest === '/customer/callback') return 'customer/callback';
  if (rest === '/customer/verification') return 'customer/verification';
  return /^\/customer(\/|$)/.test(rest) ? 'customer' : 'other';
}

function sep38Route(rest: string): Route {
  const m = /^\/(info|prices|price|quote)(\/|$)/.exec(rest);
  return m ? (m[1] as Route) : 'other';
}

function sep31Route(rest: string): Route {
  if (rest === '/info') return 'info';
  if (rest === '/transactions') return 'transactions';
  if (/^\/transactions\/[^/]+\/callback$/.test(rest)) return 'transaction/callback';
  return /^\/transactions\/[^/]+$/.test(rest) ? 'transaction' : 'other';
}

/** SEP-24 and SEP-6 share /info, /transaction and /transactions. */
function transferRoute(rest: string): Route {
  if (rest === '/info') return 'info';
  if (rest === '/transaction') return 'transaction';
  if (rest === '/transactions') return 'transactions';
  return 'other';
}

function sep24Route(rest: string): Route {
  if (/^\/transactions\/(deposit|withdraw)\/interactive$/.test(rest)) return 'interactive';
  // Prova serves its popup next to the API; other anchors put it anywhere, and that is fine.
  if (rest === '/interactive') return 'interactive/page';
  return transferRoute(rest);
}

function sep6Route(rest: string): Route {
  if (rest === '/deposit') return 'deposit';
  if (rest === '/withdraw') return 'withdraw';
  return transferRoute(rest);
}

/** What follows `endpoint` in `url`, or null when the url isn't under it. */
function under(endpoint: string | undefined, url: URL): string | null {
  if (!endpoint) return null;
  const full = trimmed(url.origin + url.pathname);
  if (full === endpoint) return '';
  return full.startsWith(`${endpoint}/`) ? full.slice(endpoint.length) : null;
}

/**
 * Says which SEP endpoint a request is for, or null when it is none of ours:
 * most of what a page requests, which the extension must leave alone.
 *
 * Endpoints learned from a stellar.toml decide first. Without one, only
 * unmistakable shapes count: a /sep12-like folder, or an /auth call that
 * carries a Stellar account or a challenge.
 */
export function sepRoute(
  method: string,
  url: URL,
  body: unknown,
  known: readonly Endpoints[] = [],
): SepRoute | null {
  const path = trimmed(url.pathname);
  if (path.endsWith(TOML_PATH)) return { sep: 'SEP-1', route: 'toml' };
  for (const e of known) {
    if (under(e.auth, url) === '') return { sep: 'SEP-10', route: 'auth' };
    const kyc = under(e.kyc, url);
    if (kyc !== null) return { sep: 'SEP-12', route: sep12Route(kyc) };
    const quotes = under(e.quotes, url);
    if (quotes !== null) return { sep: 'SEP-38', route: sep38Route(quotes) };
    const payments = under(e.payments, url);
    if (payments !== null) return { sep: 'SEP-31', route: sep31Route(payments) };
    const interactive = under(e.interactive, url);
    if (interactive !== null) return { sep: 'SEP-24', route: sep24Route(interactive) };
    const transfer = under(e.transfer, url);
    if (transfer !== null) return { sep: 'SEP-6', route: sep6Route(transfer) };
  }
  const folder = /\/sep-?0*(12|31|38|24|6)(\/.*)$/i.exec(path);
  if (folder) {
    const rest = folder[2]!;
    if (folder[1] === '12') return { sep: 'SEP-12', route: sep12Route(rest) };
    if (folder[1] === '38') return { sep: 'SEP-38', route: sep38Route(rest) };
    if (folder[1] === '24') return { sep: 'SEP-24', route: sep24Route(rest) };
    if (folder[1] === '6') return { sep: 'SEP-6', route: sep6Route(rest) };
    return { sep: 'SEP-31', route: sep31Route(rest) };
  }
  if (looksLikeAuth(method, path, url, body)) return { sep: 'SEP-10', route: 'auth' };
  if (method === 'POST' && looksLikePayment(path, body)) return { sep: 'SEP-31', route: 'payment' };
  return null;
}

const field = (body: unknown, key: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined;

function looksLikeAuth(method: string, path: string, url: URL, body: unknown): boolean {
  if (!/\/(web_?)?auth$|\/sep-?0*10(\/|$)/i.test(path)) return false;
  if (method === 'GET') return /^[GMC][A-Z2-7]{55,68}$/.test(url.searchParams.get('account') ?? '');
  return method === 'POST' && typeof field(body, 'transaction') === 'string';
}

/** A transaction submitted to Horizon, or a payment simulated through Prova's own API. */
function looksLikePayment(path: string, body: unknown): boolean {
  if (/\/transactions(_async)?$/.test(path)) return typeof field(body, 'tx') === 'string';
  return path.endsWith('/_prova/payments') && field(body, 'amount') !== undefined;
}
