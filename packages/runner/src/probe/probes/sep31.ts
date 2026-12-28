import {
  isAuthError,
  isClientError,
  needEndpoint,
  needToken,
  refused,
  struck,
  unchecked,
} from '../finding.ts';
import { cite, errorOf, type Reply } from '../http.ts';
import type { Finding, Learned, Probe, ProbeContext } from '../types.ts';
import { firmQuote } from './sep38.ts';

/** An amount inside the anchor's limits: 10 when it can be, else the minimum. */
export function amountFor(sep31: Learned['sep31']): string {
  const min = sep31?.minAmount ?? null;
  const max = sep31?.maxAmount ?? null;
  let amount = 10;
  if (min !== null && amount < min) amount = min;
  if (max !== null && amount > max) amount = max;
  return String(amount);
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

const firstKey = (types: unknown, fallback: string) =>
  types && typeof types === 'object' ? (Object.keys(types)[0] ?? fallback) : fallback;

const info: Probe = {
  id: 'sep31.info',
  code: 'D1',
  group: 'SEP-31',
  name: 'Says what it receives',
  does: 'Prova asks DIRECT_PAYMENT_SERVER for GET /info',
  expect: 'answers 200 with a receive object: each asset, its limits, and the SEP-12 customer types it needs',
  feeds: true,
  async run(ctx) {
    const missing = needEndpoint(ctx, 'payments', 'DIRECT_PAYMENT_SERVER');
    if (missing) return missing;
    const reply = await ctx.http.send('SEP-31', 'GET', `${ctx.learned.endpoints.payments}/info`);
    const receive = (reply.body as { receive?: Record<string, Record<string, unknown>> } | null)?.receive;
    if (reply.status !== 200 || !receive || typeof receive !== 'object')
      return refused('GET /info has no receive object', [cite(reply)]);
    const entries = Object.entries(receive);
    const chosen = entries.find(([, a]) => a?.enabled !== false) ?? entries[0];
    if (!chosen) return refused('GET /info receives no assets', [cite(reply)]);
    const [code, asset] = chosen;
    const sep12 = (asset.sep12 ?? {}) as { sender?: { types?: unknown }; receiver?: { types?: unknown } };
    ctx.learned.sep31 = {
      asset: { code, issuer: null, id: null },
      minAmount: num(asset.min_amount),
      maxAmount: num(asset.max_amount),
      quotesRequired: asset.quotes_required === true,
      quotesSupported: asset.quotes_supported === true || asset.quotes_required === true,
      senderType: firstKey(sep12.sender?.types, 'sep31-sender'),
      receiverType: firstKey(sep12.receiver?.types, 'sep31-receiver'),
    };
    const s = ctx.learned.sep31;
    const cited = [
      cite(reply),
      `Receives ${entries.map(([c]) => c).join(', ')}; probing ${code} from ${s.minAmount ?? '?'} to ${s.maxAmount ?? '?'}`,
      `Customer types: sender ${s.senderType}, receiver ${s.receiverType}; quotes ${s.quotesRequired ? 'required' : s.quotesSupported ? 'supported' : 'not offered'}`,
    ];
    const problems: string[] = [];
    if (!sep12.sender?.types) problems.push('no sep12.sender.types');
    if (!sep12.receiver?.types) problems.push('no sep12.receiver.types');
    if (problems.length)
      return refused(
        `${code} in GET /info has ${problems.join(' and ')}: a sender can’t tell which customers to register`,
        cited,
      );
    return struck(`Receives ${code}, with its limits and customer types`, cited);
  },
};

const post = (ctx: ProbeContext, body: Record<string, unknown>, token: string | null = ctx.learned.token) =>
  ctx.http.send('SEP-31', 'POST', `${ctx.learned.endpoints.payments}/transactions`, { json: body, token });

/** A request the anchor must refuse with 400 and an error that says why. */
function mustRefuse(reply: Reply, what: string): Finding {
  const said = errorOf(reply);
  if (reply.status === 400 && said) return struck(`${what} was refused: “${said}”`, [cite(reply)]);
  if (isClientError(reply.status))
    return said
      ? struck(`${what} was refused with ${reply.status}`, [cite(reply)])
      : refused(`${what} was refused with ${reply.status} but no error saying why`, [cite(reply)]);
  if (reply.status >= 200 && reply.status < 300)
    return refused(`${what} was accepted: the anchor opened a transaction it can’t pay out`, [cite(reply)]);
  return refused(`${what} got ${reply.status || 'no answer'}, not a 400 with an error`, [cite(reply)]);
}

/** Unchecked until SEP-31 is known and there is a token. */
function ready(ctx: ProbeContext): Finding | null {
  return (
    needEndpoint(ctx, 'payments', 'DIRECT_PAYMENT_SERVER') ??
    needToken(ctx) ??
    (ctx.learned.sep31 ? null : unchecked('Needs what GET /info receives, and it said nothing usable'))
  );
}

const noToken: Probe = {
  id: 'sep31.no-token',
  code: 'D2',
  group: 'SEP-31',
  name: 'Refuses a transaction without a token',
  does: 'Prova posts a transaction with no Authorization header',
  expect: 'refuses it with 401 or 403',
  async run(ctx) {
    const missing = needEndpoint(ctx, 'payments', 'DIRECT_PAYMENT_SERVER');
    if (missing) return missing;
    const reply = await post(
      ctx,
      { amount: amountFor(ctx.learned.sep31), asset_code: ctx.learned.sep31?.asset.code ?? 'USDC' },
      null,
    );
    if (isAuthError(reply.status)) return struck('A transaction without a token was refused', [cite(reply)]);
    return refused(`A transaction without a token got ${reply.status || 'no answer'}, not 401 or 403`, [
      cite(reply),
    ]);
  },
};

const noAmount: Probe = {
  id: 'sep31.no-amount',
  code: 'D3',
  group: 'SEP-31',
  name: 'Refuses a transaction with no amount',
  does: 'Prova posts a transaction with an asset_code and nothing else',
  expect: 'refuses it with 400 and an error naming what’s missing',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    return mustRefuse(
      await post(ctx, { asset_code: ctx.learned.sep31!.asset.code }),
      'A transaction with no amount',
    );
  },
};

const unknownAsset: Probe = {
  id: 'sep31.unknown-asset',
  code: 'D4',
  group: 'SEP-31',
  name: 'Refuses an asset it doesn’t receive',
  does: 'Prova posts a transaction for PROVAX, an asset no anchor receives',
  expect: 'refuses it with 400 and an error',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    return mustRefuse(
      await post(ctx, { amount: amountFor(ctx.learned.sep31), asset_code: 'PROVAX' }),
      'A transaction for an unknown asset',
    );
  },
};

const overLimit: Probe = {
  id: 'sep31.over-limit',
  code: 'D5',
  group: 'SEP-31',
  name: 'Refuses an amount over its limit',
  does: 'Prova posts a transaction for more than GET /info’s max_amount',
  expect: 'refuses it with 400 and an error',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const max = ctx.learned.sep31!.maxAmount;
    if (max === null) return unchecked('GET /info gives no max_amount to go over');
    return mustRefuse(
      await post(ctx, { amount: String(max * 10 + 1), asset_code: ctx.learned.sep31!.asset.code }),
      `A transaction for ${max * 10 + 1}, over the ${max} limit,`,
    );
  },
};

const customerInfo: Probe = {
  id: 'sep31.customer-info',
  code: 'D6',
  group: 'SEP-31',
  name: 'Asks for customers it doesn’t know',
  does: 'Prova posts a valid amount and asset with no sender_id or receiver_id',
  expect: 'refuses it with 400 customer_info_needed and the SEP-12 type to register',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const reply = await post(ctx, {
      amount: amountFor(ctx.learned.sep31),
      asset_code: ctx.learned.sep31!.asset.code,
    });
    const body = reply.body as { error?: unknown; type?: unknown } | null;
    if (reply.status === 400 && body?.error === 'customer_info_needed')
      return typeof body.type === 'string'
        ? struck(`Asked for SEP-12 customer info of type ${body.type}`, [cite(reply)])
        : struck('Asked for SEP-12 customer info (without a type)', [cite(reply)]);
    if (reply.status >= 200 && reply.status < 300)
      return refused('A transaction with no sender or receiver was accepted', [cite(reply)]);
    return refused(
      `Missing customers got ${reply.status || 'no answer'} “${errorOf(reply) ?? ''}”, not customer_info_needed`,
      [cite(reply)],
    );
  },
};

/** The ids of both customers when SEP-12 accepted them, or why they can't be used. */
export function customersReady(ctx: ProbeContext): { sender: string; receiver: string } | Finding {
  const c = ctx.learned.customers;
  if (!c.sender || !c.receiver)
    return unchecked(
      'Needs a sender and a receiver registered over SEP-12, and Prova couldn’t register both',
    );
  for (const [who, status] of [
    ['sender', c.senderStatus],
    ['receiver', c.receiverStatus],
  ] as const)
    if (status !== 'ACCEPTED')
      return unchecked(`Needs SEP-12 to accept the ${who}, and it is ${status ?? 'unknown'}`);
  return { sender: c.sender, receiver: c.receiver };
}

/** The body of a transaction for the registered customers. */
export function transactionBody(
  ctx: ProbeContext,
  who: { sender: string; receiver: string },
  extra: Record<string, unknown> = {},
) {
  const { asset } = ctx.learned.sep31!;
  return {
    amount: amountFor(ctx.learned.sep31),
    asset_code: asset.code,
    ...(asset.issuer ? { asset_issuer: asset.issuer } : {}),
    sender_id: who.sender,
    receiver_id: who.receiver,
    ...extra,
  };
}

export const postTransaction = post;

const open: Probe = {
  id: 'sep31.open',
  code: 'D7',
  group: 'SEP-31',
  name: 'Opens a transaction for known customers',
  does: 'Prova posts a transaction for the sender and receiver it registered, then reads it back',
  expect: 'answers 201 with an id and where to pay, and GET /transactions/:id shows it',
  feeds: true,
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const who = customersReady(ctx);
    if (!('sender' in who)) return who;
    const extra: Record<string, unknown> = {};
    const cited: string[] = [];
    if (ctx.learned.sep31!.quotesRequired) {
      const q = await firmQuote(ctx);
      if (!('id' in q)) return unchecked(`The anchor requires a quote and none came: ${q.reason}`, q.cited);
      extra.quote_id = q.id;
      extra.amount = q.sellAmount;
      extra.destination_asset = ctx.learned.sep38!.buy;
      cited.push(cite(q.reply));
    }
    const reply = await post(ctx, transactionBody(ctx, who, extra));
    cited.push(cite(reply));
    const body = reply.body as { id?: unknown; stellar_account_id?: unknown } | null;
    if (reply.status < 200 || reply.status >= 300 || typeof body?.id !== 'string')
      return refused('A transaction for accepted customers wasn’t opened', cited);
    ctx.learned.transaction = { id: body.id };
    const read = await ctx.http.send(
      'SEP-31',
      'GET',
      `${ctx.learned.endpoints.payments}/transactions/${encodeURIComponent(body.id)}`,
      {
        token: ctx.learned.token,
      },
    );
    cited.push(cite(read));
    const tx = (read.body as { transaction?: { id?: unknown; status?: unknown } } | null)?.transaction;
    if (read.status !== 200 || tx?.id !== body.id)
      return refused(`Transaction ${body.id} was opened but GET /transactions/:id doesn’t show it`, cited);
    if (typeof body.stellar_account_id !== 'string')
      return refused(`Transaction ${body.id} doesn’t say which account to pay (stellar_account_id)`, cited);
    return struck(`Opened transaction ${body.id}, now ${String(tx.status)}`, cited);
  },
};

export const SEP31_INFO: Probe = info;
export const SEP31_PROBES: readonly Probe[] = [
  noToken,
  noAmount,
  unknownAsset,
  overLimit,
  customerInfo,
  open,
];
