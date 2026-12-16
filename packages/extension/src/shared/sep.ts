/** The SEPs Prova checks, in the order a SEP-31 transfer meets them. */
export const SEPS = ['SEP-1', 'SEP-10', 'SEP-12', 'SEP-38', 'SEP-31'] as const;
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
  }
  const folder = /\/sep-?0*(12|31|38)(\/.*)$/i.exec(path);
  if (folder) {
    const rest = folder[2]!;
    if (folder[1] === '12') return { sep: 'SEP-12', route: sep12Route(rest) };
    if (folder[1] === '38') return { sep: 'SEP-38', route: sep38Route(rest) };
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
