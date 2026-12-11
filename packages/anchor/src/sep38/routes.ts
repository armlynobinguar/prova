import { uuid } from '../random.ts';
import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { requireAuth } from '../auth/require.ts';
import { readBody, text } from '../body.ts';
import type { AnchorConfig } from '../config.ts';
import { sepError } from '../errors.ts';
import { parseAsset } from './assets.ts';
import { formatDecimal, parseDecimal } from './decimal.ts';
import { canTrade, findAsset, isDeclined, type Market, type MarketAsset } from './market.ts';
import { marketPrice, priceOf, readPriceRequest, type PriceParams } from './pricing.ts';
import type { QuoteBody, QuoteStore } from './quotes.ts';

export interface Sep38Deps {
  config: AnchorConfig;
  market: Market;
  quotes: QuoteStore;
  now: () => number;
}

const PRICE_KEYS = [
  'sell_asset',
  'buy_asset',
  'sell_amount',
  'buy_amount',
  'sell_delivery_method',
  'buy_delivery_method',
  'country_code',
  'context',
] as const;

function priceParams(read: (key: string) => string | undefined): PriceParams {
  const params: PriceParams = {};
  for (const key of PRICE_KEYS) {
    const value = read(key);
    if (value !== undefined && value !== '') params[key] = value;
  }
  return params;
}

function describeAsset(a: MarketAsset) {
  return {
    asset: a.asset,
    ...(a.sellDeliveryMethods ? { sell_delivery_methods: a.sellDeliveryMethods } : {}),
    ...(a.buyDeliveryMethods ? { buy_delivery_methods: a.buyDeliveryMethods } : {}),
    ...(a.countryCodes ? { country_codes: a.countryCodes } : {}),
  };
}

/** SEP-38 quotes, mounted at /sep38. Prices are public; firm quotes need SEP-10 (403 without). */
export function sep38Routes({ config, market, quotes, now }: Sep38Deps) {
  const routes = new Hono<AnchorEnv>();
  const auth = requireAuth(config, { status: 403, now });

  routes.get('/info', (c) => c.json({ assets: market.assets.map(describeAsset) }));

  routes.get('/prices', (c) => {
    const params = priceParams((k) => c.req.query(k));
    const bySell = params.sell_asset !== undefined;
    if (bySell === (params.buy_asset !== undefined)) {
      return sepError(c, 400, 'Send exactly one of sell_asset and buy_asset');
    }
    const side = bySell ? 'sell' : 'buy';
    const id = (bySell ? params.sell_asset : params.buy_asset)!;
    const amount = bySell ? params.sell_amount : params.buy_amount;
    const other = bySell ? params.buy_amount : params.sell_amount;
    if (other !== undefined)
      return sepError(c, 400, `${side === 'sell' ? 'buy' : 'sell'}_amount cannot be sent here`);

    const parsed = parseAsset(id);
    if (!parsed.ok) return sepError(c, 400, parsed.error);
    const asset = findAsset(market, id);
    if (!asset) return sepError(c, 400, `${id} is not traded here: see GET /info`);
    if (amount === undefined) return sepError(c, 400, `${side}_amount is required with ${side}_asset`);
    const value = parseDecimal(amount, asset.decimals);
    if (value === null || value === 0n) {
      return sepError(
        c,
        400,
        `${side}_amount must be a positive number with at most ${asset.decimals} decimals`,
      );
    }

    const ownMethod = bySell ? params.sell_delivery_method : params.buy_delivery_method;
    const ownMethods = bySell ? asset.sellDeliveryMethods : asset.buyDeliveryMethods;
    if (ownMethod !== undefined && !ownMethods?.some((m) => m.name === ownMethod)) {
      return sepError(c, 400, `${side}_delivery_method ${ownMethod} is not offered for ${id}`);
    }
    const counterMethod = bySell ? params.buy_delivery_method : params.sell_delivery_method;

    const counters = market.assets.filter((a) => {
      const [s, b] = bySell ? [asset, a] : [a, asset];
      if (!canTrade(s, b) || isDeclined(market, s, b)) return false;
      const methods = bySell ? a.buyDeliveryMethods : a.sellDeliveryMethods;
      if (counterMethod !== undefined && !methods?.some((m) => m.name === counterMethod)) return false;
      if (
        params.country_code !== undefined &&
        a.countryCodes &&
        !a.countryCodes.includes(params.country_code)
      ) {
        return false;
      }
      return true;
    });
    const rows = counters.map((a) => ({
      asset: a.asset,
      price: formatDecimal(bySell ? marketPrice(asset, a) : marketPrice(a, asset)),
      decimals: a.decimals,
    }));
    return c.json(bySell ? { buy_assets: rows } : { sell_assets: rows });
  });

  routes.get('/price', (c) => {
    const req = readPriceRequest(
      market,
      priceParams((k) => c.req.query(k)),
      false,
    );
    if (!req.ok) return sepError(c, 400, req.error);
    const price = priceOf(market, req.value);
    if (!price.ok) return sepError(c, 400, price.error);
    return c.json(price.value);
  });

  routes.post('/quote', auth, async (c) => {
    const body = await readBody(c.req.raw);
    if (!body.ok) return sepError(c, 400, body.error);
    const req = readPriceRequest(
      market,
      priceParams((k) => text(body.fields, k)),
      true,
    );
    if (!req.ok) return sepError(c, 400, req.error);

    const at = now();
    const expiresAt = at + market.quoteTtlSeconds * 1000;
    const expireAfter = text(body.fields, 'expire_after');
    if (expireAfter !== undefined) {
      const wanted = Date.parse(expireAfter);
      if (Number.isNaN(wanted)) return sepError(c, 400, 'expire_after must be an ISO 8601 date-time');
      if (wanted > expiresAt) {
        return sepError(
          c,
          400,
          `expire_after is too late: Prova's quotes last ${market.quoteTtlSeconds} seconds, until ${new Date(expiresAt).toISOString()}`,
        );
      }
    }

    const price = priceOf(market, req.value);
    if (!price.ok) return sepError(c, 400, price.error);
    const quote: QuoteBody = {
      id: uuid(),
      expires_at: new Date(expiresAt).toISOString(),
      ...price.value,
      sell_asset: req.value.sell.asset,
      buy_asset: req.value.buy.asset,
      ...(req.value.sellDeliveryMethod ? { sell_delivery_method: req.value.sellDeliveryMethod } : {}),
      ...(req.value.buyDeliveryMethod ? { buy_delivery_method: req.value.buyDeliveryMethod } : {}),
    };
    quotes.save({ body: quote, sub: c.get('account')!, createdAt: at, expiresAt });
    return c.json(quote, 201);
  });

  routes.get('/quote/:id', auth, (c) => {
    const quote = quotes.get(c.req.param('id'));
    if (!quote || quote.sub !== c.get('account'))
      return sepError(c, 404, `No quote with id ${c.req.param('id')}`);
    return c.json(quote.body);
  });

  return routes;
}
