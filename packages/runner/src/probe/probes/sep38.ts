import {
  isAuthError,
  isClientError,
  needEndpoint,
  needToken,
  refused,
  secs,
  struck,
  unchecked,
} from '../finding.ts';
import { cite, type Reply } from '../http.ts';
import type { Finding, Probe, ProbeContext } from '../types.ts';
import { amountFor, customersReady, postTransaction, transactionBody } from './sep31.ts';

/** Asset Identification Format, as SEP-38 names assets. */
const ASSET = /^(stellar:native|stellar:[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}|iso4217:[A-Z]{3})$/;
const DECIMAL = /^\d+(\.\d+)?$/;

interface AssetInfo {
  asset?: unknown;
  buy_delivery_methods?: { name?: unknown }[];
  country_codes?: unknown;
}

const quotes = (ctx: ProbeContext) => ctx.learned.endpoints.quotes!;

/** The query or body every price request shares: what is sold, how much, and for what. */
function pricing(ctx: ProbeContext): Record<string, string> {
  const p = ctx.learned.sep38!;
  return {
    sell_asset: p.sell,
    buy_asset: p.buy,
    sell_amount: amountFor(ctx.learned.sep31),
    context: 'sep31',
    ...(p.buyMethod ? { buy_delivery_method: p.buyMethod } : {}),
    ...(p.country ? { country_code: p.country } : {}),
  };
}

function ready(ctx: ProbeContext): Finding | null {
  return (
    needEndpoint(ctx, 'quotes', 'ANCHOR_QUOTE_SERVER') ??
    (ctx.learned.sep38 ? null : unchecked('Needs a pair to price from GET /info, and it listed none'))
  );
}

const info: Probe = {
  id: 'sep38.info',
  code: 'Q1',
  group: 'SEP-38',
  name: 'Lists what it trades',
  does: 'Prova asks ANCHOR_QUOTE_SERVER for GET /info',
  expect: 'answers 200 with assets in Asset Identification Format (stellar:CODE:ISSUER, iso4217:XXX)',
  feeds: true,
  async run(ctx) {
    const missing = needEndpoint(ctx, 'quotes', 'ANCHOR_QUOTE_SERVER');
    if (missing) return missing;
    const reply = await ctx.http.send('SEP-38', 'GET', `${quotes(ctx)}/info`);
    const assets = (reply.body as { assets?: AssetInfo[] } | null)?.assets;
    if (reply.status !== 200 || !Array.isArray(assets) || assets.length === 0)
      return refused('GET /info lists no assets', [cite(reply)]);
    const names = assets.map((a) => String(a.asset));
    const bad = names.filter((n) => !ASSET.test(n));
    const code = ctx.learned.sep31?.asset.code;
    const sell =
      names.find((n) => code !== undefined && n.startsWith(`stellar:${code}:`)) ??
      names.find((n) => n.startsWith('stellar:'));
    const buyInfo =
      assets.find((a) => a.asset !== sell && String(a.asset).startsWith('iso4217:')) ??
      assets.find((a) => a.asset !== sell);
    const cited = [cite(reply), `Trades ${names.join(', ')}`];
    if (sell && buyInfo) {
      const country = Array.isArray(buyInfo.country_codes) ? buyInfo.country_codes[0] : undefined;
      const method = buyInfo.buy_delivery_methods?.[0]?.name;
      ctx.learned.sep38 = {
        sell,
        buy: String(buyInfo.asset),
        buyMethod: typeof method === 'string' ? method : null,
        country: typeof country === 'string' ? country : null,
      };
      const issuer = sell.split(':')[2];
      if (ctx.learned.sep31 && sell.startsWith(`stellar:${ctx.learned.sep31.asset.code}:`))
        ctx.learned.sep31.asset = { ...ctx.learned.sep31.asset, issuer: issuer ?? null, id: sell };
      cited.push(`Probing ${sell} for ${ctx.learned.sep38.buy}`);
    }
    if (bad.length) return refused(`Not in Asset Identification Format: ${bad.join(', ')}`, cited);
    if (!sell) return refused('GET /info lists no Stellar asset to sell', cited);
    return struck(`Trades ${names.length} assets`, cited);
  },
};

const prices: Probe = {
  id: 'sep38.prices',
  code: 'Q2',
  group: 'SEP-38',
  name: 'Prices what it sells for',
  does: 'Prova asks GET /prices for the Stellar asset and an amount',
  expect: 'answers 200 with buy_assets, each a price as a decimal string',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const reply = await ctx.http.send('SEP-38', 'GET', `${quotes(ctx)}/prices`, {
      query: { sell_asset: ctx.learned.sep38!.sell, sell_amount: amountFor(ctx.learned.sep31) },
    });
    const rows = (
      reply.body as { buy_assets?: { asset?: unknown; price?: unknown; decimals?: unknown }[] } | null
    )?.buy_assets;
    if (reply.status !== 200 || !Array.isArray(rows))
      return refused('GET /prices has no buy_assets', [cite(reply)]);
    const bad = rows.filter(
      (r) => typeof r.price !== 'string' || !DECIMAL.test(r.price) || typeof r.decimals !== 'number',
    );
    const cited = [cite(reply), ...rows.slice(0, 5).map((r) => `${String(r.asset)} at ${String(r.price)}`)];
    if (rows.length === 0) return refused('GET /prices prices nothing for the asset GET /info lists', cited);
    if (bad.length) return refused(`${bad.length} buy_assets lack a decimal-string price or decimals`, cited);
    return struck(`Prices ${rows.length} assets`, cited);
  },
};

const price: Probe = {
  id: 'sep38.price',
  code: 'Q3',
  group: 'SEP-38',
  name: 'Gives an indicative price',
  does: 'Prova asks GET /price for the pair, an amount and context sep31',
  expect: 'answers 200 with price, sell_amount, buy_amount and fee',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const reply = await ctx.http.send('SEP-38', 'GET', `${quotes(ctx)}/price`, { query: pricing(ctx) });
    const body = (reply.body ?? {}) as Record<string, unknown>;
    const missing = ['price', 'sell_amount', 'buy_amount', 'fee'].filter((k) => body[k] === undefined);
    const cited = [cite(reply)];
    if (reply.status !== 200) return refused(`GET /price got ${reply.status || 'no answer'}`, cited);
    cited.push(
      `price ${String(body.price)}, sells ${String(body.sell_amount)}, buys ${String(body.buy_amount)}`,
    );
    if (missing.length) return refused(`GET /price has no ${missing.join(', ')}`, cited);
    if (Number(body.sell_amount) !== Number(amountFor(ctx.learned.sep31)))
      return refused(
        `Asked to sell ${amountFor(ctx.learned.sep31)}, priced ${String(body.sell_amount)}`,
        cited,
      );
    return struck('Gave a price, both amounts and the fee', cited);
  },
};

const noToken: Probe = {
  id: 'sep38.no-token',
  code: 'Q4',
  group: 'SEP-38',
  name: 'Refuses a firm quote without a token',
  does: 'Prova posts POST /quote with no Authorization header',
  expect: 'refuses it with 401 or 403',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const reply = await ctx.http.send('SEP-38', 'POST', `${quotes(ctx)}/quote`, { json: pricing(ctx) });
    if (isAuthError(reply.status)) return struck('A firm quote needs a token', [cite(reply)]);
    return refused(`POST /quote without a token got ${reply.status || 'no answer'}, not 401 or 403`, [
      cite(reply),
    ]);
  },
};

export interface FirmQuote {
  reply: Reply;
  id: string;
  expiresAt: number;
  sellAmount: string;
}

/** Asks for a firm quote, or says why there is none. */
export async function firmQuote(ctx: ProbeContext): Promise<FirmQuote | Finding> {
  const not = ready(ctx) ?? needToken(ctx);
  if (not) return not;
  const reply = await ctx.http.send('SEP-38', 'POST', `${quotes(ctx)}/quote`, {
    json: pricing(ctx),
    token: ctx.learned.token,
  });
  const body = (reply.body ?? {}) as Record<string, unknown>;
  const expiresAt = typeof body.expires_at === 'string' ? Date.parse(body.expires_at) : NaN;
  if (reply.status < 200 || reply.status >= 300 || typeof body.id !== 'string')
    return refused(`POST /quote got ${reply.status || 'no answer'}, not a quote`, [cite(reply)]);
  if (Number.isNaN(expiresAt)) return refused(`Quote ${body.id} has no expires_at`, [cite(reply)]);
  return {
    reply,
    id: body.id,
    expiresAt,
    sellAmount: String(body.sell_amount ?? amountFor(ctx.learned.sep31)),
  };
}

const isQuote = (q: FirmQuote | Finding): q is FirmQuote => 'id' in q;

const quote: Probe = {
  id: 'sep38.quote',
  code: 'Q5',
  group: 'SEP-38',
  name: 'Gives a firm quote with expires_at',
  does: 'Prova posts POST /quote for the pair with its token, then reads the quote back',
  expect:
    'answers with an id, an expires_at in the future, the price and amounts, and GET /quote/:id gives the same quote',
  async run(ctx) {
    const q = await firmQuote(ctx);
    if (!isQuote(q)) return q;
    const cited = [
      cite(q.reply),
      `expires_at ${new Date(q.expiresAt).toISOString()}, ${secs(q.expiresAt - ctx.now())} away`,
    ];
    if (q.expiresAt <= ctx.now()) return refused('The quote had already expired when it was given', cited);
    const read = await ctx.http.send('SEP-38', 'GET', `${quotes(ctx)}/quote/${encodeURIComponent(q.id)}`, {
      token: ctx.learned.token,
    });
    cited.push(cite(read));
    if (read.status !== 200 || (read.body as { id?: unknown } | null)?.id !== q.id)
      return refused(`GET /quote/${q.id} doesn’t give the quote back`, cited);
    return struck(`Quote ${q.id} lasts ${secs(q.expiresAt - ctx.now())}`, cited);
  },
};

/** A firm quote and the customers to use it with, or why the quote can't be tried. */
async function quoteToUse(ctx: ProbeContext) {
  if (!ctx.learned.endpoints.payments || !ctx.learned.sep31)
    return unchecked('Honouring a quote means opening a SEP-31 transaction with it, and SEP-31 isn’t there');
  const who = customersReady(ctx);
  if (!('sender' in who)) return who;
  const q = await firmQuote(ctx);
  if (!isQuote(q)) return q.verdict === 'refused' ? unchecked(`No quote to try: ${q.reason}`, q.cited) : q;
  return { who, q };
}

const useQuote = (ctx: ProbeContext, who: { sender: string; receiver: string }, q: FirmQuote) =>
  postTransaction(
    ctx,
    transactionBody(ctx, who, {
      quote_id: q.id,
      amount: q.sellAmount,
      destination_asset: ctx.learned.sep38!.buy,
    }),
  );

const honoured: Probe = {
  id: 'sep38.honoured',
  code: 'Q6',
  group: 'SEP-38',
  name: 'Honours a quote before it expires',
  does: 'Prova gets a firm quote and at once opens a SEP-31 transaction with its quote_id',
  expect: 'opens the transaction (201) at the quoted price',
  async run(ctx) {
    const got = await quoteToUse(ctx);
    if (!('q' in got)) return got;
    const reply = await useQuote(ctx, got.who, got.q);
    const cited = [
      cite(got.q.reply),
      `Used ${secs(got.q.expiresAt - ctx.now())} before expires_at`,
      cite(reply),
    ];
    if (reply.status >= 200 && reply.status < 300) return struck('A live quote opened a transaction', cited);
    return refused(`A quote with ${secs(got.q.expiresAt - ctx.now())} left was refused`, cited);
  },
};

const expired: Probe = {
  id: 'sep38.expired',
  code: 'Q7',
  group: 'SEP-38',
  name: 'Refuses a quote after it expires',
  does: 'Prova gets a firm quote, waits until expires_at has passed, then opens a SEP-31 transaction with it',
  expect: 'refuses the transaction (4xx): an expired price is no price',
  async run(ctx) {
    const got = await quoteToUse(ctx);
    if (!('q' in got)) return got;
    const waitMs = got.q.expiresAt - ctx.now() + 1500;
    if (waitMs > ctx.maxWaitMs)
      return unchecked(
        `The quote lasts another ${secs(waitMs)}, longer than Prova waits (${secs(ctx.maxWaitMs)}): pass --wait ${Math.ceil(waitMs / 1000) + 5} to sit it out`,
        [cite(got.q.reply)],
      );
    await ctx.wait(Math.max(0, waitMs), 'Prova waits out the quote’s expires_at');
    const reply = await useQuote(ctx, got.who, got.q);
    const cited = [
      cite(got.q.reply),
      `expires_at ${new Date(got.q.expiresAt).toISOString()}, used at ${new Date(ctx.now()).toISOString()}`,
      cite(reply),
    ];
    if (isClientError(reply.status)) return struck('The expired quote was refused', cited);
    if (reply.status >= 200 && reply.status < 300)
      return refused('A quote past its expires_at still opened a transaction at the old price', cited);
    return refused(`An expired quote got ${reply.status || 'no answer'}, not a 4xx refusal`, cited);
  },
};

export const SEP38_PROBES: readonly Probe[] = [info, prices, price, noToken, quote];
export const QUOTE_EXPIRY_PROBES: readonly Probe[] = [honoured, expired];
