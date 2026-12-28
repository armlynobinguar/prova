import { readTomlTop } from '@prova/checks/toml';
import { SAMPLE_RECEIVER, SAMPLE_SENDER } from '../flow/customers.ts';
import type { VariableSpec } from './variables.ts';

export interface Pair {
  name: string;
  value: string;
}

/** A request as it is written: {{names}} and all. */
export interface Draft {
  method: string;
  url: string;
  params: Pair[];
  headers: Pair[];
  /** JSON, or '' for none. */
  body: string;
}

export interface Template extends Draft {
  id: string;
  title: string;
  sep: string;
  /** What it does, in a line. */
  about: string;
  /** The variables its answer fills. */
  fills: readonly string[];
  /** Reads those from the answer. */
  read?: (body: unknown) => Record<string, string | undefined>;
}

export interface Group {
  name: string;
  requests: readonly Template[];
}

/** Every variable the requests share, in the order a transfer meets them. */
export const VARIABLES: readonly VariableSpec[] = [
  { name: 'anchor', about: 'The anchor this page came with' },
  { name: 'account', about: 'A random test account made in your browser' },
  { name: 'amount', about: 'USDC to send', start: '100' },
  { name: 'buy_asset', about: 'What the receiver gets', start: 'iso4217:PHP' },
  { name: 'delivery_method', about: 'How it is paid out', start: 'bank_account' },
  { name: 'auth_server', about: 'WEB_AUTH_ENDPOINT' },
  { name: 'kyc_server', about: 'KYC_SERVER' },
  { name: 'quote_server', about: 'ANCHOR_QUOTE_SERVER' },
  { name: 'transfer_server', about: 'DIRECT_PAYMENT_SERVER' },
  { name: 'signing_key', about: 'The anchor’s SIGNING_KEY' },
  { name: 'signed_challenge', about: 'The challenge, signed with your test account', secret: true },
  { name: 'token', about: 'Your SEP-10 token', secret: true },
  { name: 'sender_id', about: 'The sender’s SEP-12 id' },
  { name: 'receiver_id', about: 'The receiver’s SEP-12 id' },
  { name: 'usdc', about: 'The Stellar USDC this anchor trades' },
  { name: 'quote_id', about: 'The firm quote' },
  { name: 'transaction_id', about: 'The SEP-31 transaction' },
  { name: 'pay_to', about: 'The account to pay' },
  { name: 'memo', about: 'The memo to pay with' },
  { name: 'memo_type', about: 'The kind of memo' },
  { name: 'callback_url', about: 'Where your server takes callbacks' },
  { name: 'sep24_server', about: 'TRANSFER_SERVER_SEP0024' },
  { name: 'sep6_server', about: 'TRANSFER_SERVER' },
  { name: 'interactive_url', about: 'The SEP-24 page to open in a popup' },
  { name: 'sep24_id', about: 'The SEP-24 deposit' },
  { name: 'sep6_id', about: 'The SEP-6 withdrawal' },
  { name: 'withdraw_to', about: 'The account to pay a withdrawal into' },
  { name: 'withdraw_memo', about: 'The memo to pay a withdrawal with' },
];

const AUTH: Pair = { name: 'Authorization', value: 'Bearer {{token}}' };
const JSON_TYPE: Pair = { name: 'Content-Type', value: 'application/json' };
const json = (value: unknown) => JSON.stringify(value, null, 2);
const pairs = (o: Record<string, string>): Pair[] =>
  Object.entries(o).map(([name, value]) => ({ name, value }));

const at = (body: unknown, key: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined;
const text = (body: unknown, key: string): string | undefined => {
  const v = at(body, key);
  return typeof v === 'string' && v !== '' ? v : undefined;
};

type Given = Partial<Template> & Pick<Template, 'id' | 'title' | 'sep' | 'method' | 'url' | 'about'>;
const request = (t: Given): Template => ({ params: [], headers: [], body: '', fills: [], ...t });

const discover = request({
  id: 'toml',
  title: 'Read stellar.toml',
  sep: 'SEP-1',
  method: 'GET',
  url: '{{anchor}}/.well-known/stellar.toml',
  about: 'Names the network, the signing key and every server. Start here.',
  fills: [
    'auth_server',
    'kyc_server',
    'quote_server',
    'transfer_server',
    'signing_key',
    'sep24_server',
    'sep6_server',
  ],
  read: (body) => {
    const top = typeof body === 'string' ? readTomlTop(body) : {};
    return {
      auth_server: top.WEB_AUTH_ENDPOINT,
      kyc_server: top.KYC_SERVER,
      quote_server: top.ANCHOR_QUOTE_SERVER,
      transfer_server: top.DIRECT_PAYMENT_SERVER,
      signing_key: top.SIGNING_KEY,
      sep24_server: top.TRANSFER_SERVER_SEP0024,
      sep6_server: top.TRANSFER_SERVER,
    };
  },
});

const signIn = [
  request({
    id: 'challenge',
    title: 'Ask for a challenge',
    sep: 'SEP-10',
    method: 'GET',
    url: '{{auth_server}}',
    params: pairs({ account: '{{account}}' }),
    about: 'The playground checks the answer, then signs it with your test account.',
    // Signed in the browser from the answer, when it passes the checks: see bench.ts.
    fills: ['signed_challenge'],
  }),
  request({
    id: 'token',
    title: 'Swap it for a token',
    sep: 'SEP-10',
    method: 'POST',
    url: '{{auth_server}}',
    headers: [JSON_TYPE],
    body: json({ transaction: '{{signed_challenge}}' }),
    about: 'A signed challenge works once. The token goes into every protected request.',
    fills: ['token'],
    read: (body) => ({ token: text(body, 'token') }),
  }),
];

const customer = (who: 'sender' | 'receiver', details: Record<string, string>, about: [string, string]) => [
  request({
    id: who,
    title: `Send the ${who}’s details`,
    sep: 'SEP-12',
    method: 'PUT',
    url: '{{kyc_server}}/customer',
    headers: [AUTH, JSON_TYPE],
    body: json(details),
    about: about[0],
    fills: [`${who}_id`],
    read: (body) => ({ [`${who}_id`]: text(body, 'id') }),
  }),
  request({
    id: `${who}-status`,
    title: `Read the ${who}’s status`,
    sep: 'SEP-12',
    method: 'GET',
    url: '{{kyc_server}}/customer',
    params: pairs({ id: `{{${who}_id}}`, type: `sep31-${who}` }),
    headers: [AUTH],
    about: about[1],
  }),
];

const customers = [
  ...customer('sender', SAMPLE_SENDER, [
    'Ana is made up. Leave a field out to see what the anchor asks for.',
    'Only an ACCEPTED customer can take part in a transfer.',
  ]),
  ...customer('receiver', SAMPLE_RECEIVER, [
    'Receivers need other fields than senders: here, a bank account.',
    'Ask again later when it says PROCESSING.',
  ]),
];

const quotes = [
  request({
    id: 'quote-info',
    title: 'See what it trades',
    sep: 'SEP-38',
    method: 'GET',
    url: '{{quote_server}}/info',
    about: 'The assets, and the ways to pay out.',
    fills: ['usdc'],
    read: (body) => {
      const assets = at(body, 'assets');
      const ids = Array.isArray(assets) ? assets.map((a) => text(a, 'asset')) : [];
      return { usdc: ids.find((id) => id?.startsWith('stellar:USDC:')) };
    },
  }),
  request({
    id: 'price',
    title: 'Ask for a price',
    sep: 'SEP-38',
    method: 'GET',
    url: '{{quote_server}}/price',
    params: pairs({
      context: 'sep31',
      sell_asset: '{{usdc}}',
      buy_asset: '{{buy_asset}}',
      sell_amount: '{{amount}}',
    }),
    about: 'Indicative only: it can change before you use it.',
  }),
  request({
    id: 'quote',
    title: 'Get a firm quote',
    sep: 'SEP-38',
    method: 'POST',
    url: '{{quote_server}}/quote',
    headers: [AUTH, JSON_TYPE],
    body: json({
      context: 'sep31',
      sell_asset: '{{usdc}}',
      buy_asset: '{{buy_asset}}',
      sell_amount: '{{amount}}',
      buy_delivery_method: '{{delivery_method}}',
    }),
    about: 'Holds the price until expires_at. Open the transaction before then.',
    fills: ['quote_id'],
    read: (body) => ({ quote_id: text(body, 'id') }),
  }),
  request({
    id: 'quote-read',
    title: 'Read the quote again',
    sep: 'SEP-38',
    method: 'GET',
    url: '{{quote_server}}/quote/{{quote_id}}',
    headers: [AUTH],
    about: 'The same quote, by its id.',
  }),
];

const payments = [
  request({
    id: 'transfer-info',
    title: 'See what it takes',
    sep: 'SEP-31',
    method: 'GET',
    url: '{{transfer_server}}/info',
    about: 'The assets it receives, with their limits and fees.',
  }),
  request({
    id: 'transfer',
    title: 'Open the transaction',
    sep: 'SEP-31',
    method: 'POST',
    url: '{{transfer_server}}/transactions',
    headers: [AUTH, JSON_TYPE],
    body: json({
      amount: '{{amount}}',
      asset_code: 'USDC',
      sender_id: '{{sender_id}}',
      receiver_id: '{{receiver_id}}',
      quote_id: '{{quote_id}}',
      destination_asset: '{{buy_asset}}',
    }),
    about: 'Says which account to pay, and the memo that tells the anchor whose payment it is.',
    fills: ['transaction_id', 'pay_to', 'memo', 'memo_type'],
    read: (body) => ({
      transaction_id: text(body, 'id'),
      pay_to: text(body, 'stellar_account_id'),
      memo: text(body, 'stellar_memo'),
      memo_type: text(body, 'stellar_memo_type'),
    }),
  }),
  request({
    id: 'callback',
    title: 'Register a callback',
    sep: 'SEP-31',
    method: 'PUT',
    url: '{{transfer_server}}/transactions/{{transaction_id}}/callback',
    headers: [AUTH, JSON_TYPE],
    body: json({ url: '{{callback_url}}' }),
    about: 'The anchor tells this address about every change of status.',
  }),
  request({
    id: 'pay',
    title: 'Pay it',
    sep: 'Prova',
    method: 'POST',
    url: '{{anchor}}/_prova/payments',
    headers: [JSON_TYPE],
    body: json({ amount: '{{amount}}', to: '{{pay_to}}', memo: '{{memo}}', memo_type: '{{memo_type}}' }),
    about: 'Tells Prova a USDC payment arrived, as Horizon would. No real funds move.',
  }),
  request({
    id: 'status',
    title: 'Read the transaction',
    sep: 'SEP-31',
    method: 'GET',
    url: '{{transfer_server}}/transactions/{{transaction_id}}',
    headers: [AUTH],
    about: 'Ask until it is completed, refunded, expired or error. Then stop.',
  }),
];

const transfers = [
  request({
    id: 'sep24-info',
    title: 'See what it deposits and withdraws',
    sep: 'SEP-24',
    method: 'GET',
    url: '{{sep24_server}}/info',
    about: 'Each asset, whether it is enabled, its limits and fee.',
  }),
  request({
    id: 'sep24-deposit',
    title: 'Start an interactive deposit',
    sep: 'SEP-24',
    method: 'POST',
    url: '{{sep24_server}}/transactions/deposit/interactive',
    headers: [AUTH, JSON_TYPE],
    body: json({ asset_code: 'USDC', amount: '{{amount}}', account: '{{account}}' }),
    about: 'Answers with a page to open in a popup. Finish it there, then read the transaction.',
    fills: ['interactive_url', 'sep24_id'],
    read: (body) => ({ interactive_url: text(body, 'url'), sep24_id: text(body, 'id') }),
  }),
  request({
    id: 'sep24-status',
    title: 'Read the deposit',
    sep: 'SEP-24',
    method: 'GET',
    url: '{{sep24_server}}/transaction',
    params: pairs({ id: '{{sep24_id}}' }),
    headers: [AUTH],
    about: 'incomplete until the page is done. Stop at completed, refunded, expired or error.',
  }),
  request({
    id: 'sep6-info',
    title: 'See what it moves without a popup',
    sep: 'SEP-6',
    method: 'GET',
    url: '{{sep6_server}}/info',
    about: 'Deposits and withdrawals over plain requests, each behind SEP-10.',
  }),
  request({
    id: 'sep6-withdraw',
    title: 'Ask for a withdrawal',
    sep: 'SEP-6',
    method: 'GET',
    url: '{{sep6_server}}/withdraw',
    params: pairs({ asset_code: 'USDC', funding_method: 'bank_account', amount: '{{amount}}' }),
    headers: [AUTH],
    about:
      'Says where to pay and with which memo: Pay it, with withdraw_to and withdraw_memo. A 403 names the fields to send through SEP-12 first.',
    fills: ['sep6_id', 'withdraw_to', 'withdraw_memo'],
    read: (body) => ({
      sep6_id: text(body, 'id'),
      withdraw_to: text(body, 'account_id'),
      withdraw_memo: text(body, 'memo'),
    }),
  }),
  request({
    id: 'sep6-status',
    title: 'Read the withdrawal',
    sep: 'SEP-6',
    method: 'GET',
    url: '{{sep6_server}}/transaction',
    params: pairs({ id: '{{sep6_id}}' }),
    headers: [AUTH],
    about: 'Watch for pending_customer_info_update: it names fields to send through SEP-12.',
  }),
];

/** Every request of a SEP-31 transfer, in order, then deposits and withdrawals. Each takes what the ones before it filled in. */
export const COLLECTION: readonly Group[] = [
  { name: 'Discover', requests: [discover] },
  { name: 'Sign in', requests: signIn },
  { name: 'Customers', requests: customers },
  { name: 'Quotes', requests: quotes },
  { name: 'Payments', requests: payments },
  { name: 'Deposits and withdrawals', requests: transfers },
];

export const REQUESTS: readonly Template[] = COLLECTION.flatMap((g) => g.requests);

export const requestById = (id: string | null): Template | undefined => REQUESTS.find((r) => r.id === id);

/** The request whose answer fills a variable. */
export const fillerOf = (variable: string): Template | undefined =>
  REQUESTS.find((r) => r.fills.includes(variable));

/** A copy to edit. */
export function draftOf(t: Draft): Draft {
  return {
    method: t.method,
    url: t.url,
    params: t.params.map((p) => ({ ...p })),
    headers: t.headers.map((p) => ({ ...p })),
    body: t.body,
  };
}

export const sameDraft = (a: Draft, b: Draft) => JSON.stringify(draftOf(a)) === JSON.stringify(draftOf(b));

/** Everything written in a draft, to look for {{names}} in. */
export const wordsOf = (d: Draft) =>
  [d.url, ...[...d.params, ...d.headers].flatMap((p) => [p.name, p.value]), d.body].join('\n');
