import { parseAsset } from './assets.ts';
import { div, formatDecimal, fromInt, mul, mulDiv, parseDecimal, round, type Decimal } from './decimal.ts';
import { canTrade, findAsset, isDeclined, type Market, type MarketAsset } from './market.ts';

/** Prices are quoted to this many decimals, then used as quoted, so clients can redo the sums. */
export const PRICE_DECIMALS = 10;

/** The parameters GET /price and POST /quote share. */
export interface PriceParams {
  sell_asset?: string | undefined;
  buy_asset?: string | undefined;
  sell_amount?: string | undefined;
  buy_amount?: string | undefined;
  sell_delivery_method?: string | undefined;
  buy_delivery_method?: string | undefined;
  country_code?: string | undefined;
  context?: string | undefined;
}

export interface PriceRequest {
  sell: MarketAsset;
  buy: MarketAsset;
  amount: { side: 'sell' | 'buy'; value: Decimal };
  sellDeliveryMethod: string | null;
  buyDeliveryMethod: string | null;
  countryCode: string | null;
}

/** The body of GET /price, and the priced part of a quote. */
export interface Price {
  total_price: string;
  price: string;
  sell_amount: string;
  buy_amount: string;
  fee: { total: string; asset: string; details: { name: string; description: string; amount: string }[] };
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

/**
 * Validates a price or quote request against the market. A quote is stricter:
 * it needs `context`, and a delivery method wherever an asset offers more than one.
 */
export function readPriceRequest(market: Market, params: PriceParams, firm: boolean): Result<PriceRequest> {
  if (params.context === undefined && firm) return fail('context is required: Prova quotes for sep31');
  if (params.context !== undefined && params.context !== 'sep31') {
    return fail(`context must be sep31: Prova serves SEP-31 only, got ${params.context}`);
  }

  const sell = readAsset(market, params.sell_asset, 'sell_asset');
  if (!sell.ok) return sell;
  const buy = readAsset(market, params.buy_asset, 'buy_asset');
  if (!buy.ok) return buy;
  if (!canTrade(sell.value, buy.value)) {
    return fail(`Prova does not trade ${sell.value.asset} for ${buy.value.asset}`);
  }
  if (isDeclined(market, sell.value, buy.value)) {
    return fail(`Prova has no price for ${sell.value.asset} to ${buy.value.asset} right now`);
  }

  if ((params.sell_amount === undefined) === (params.buy_amount === undefined)) {
    return fail('Send exactly one of sell_amount and buy_amount');
  }
  const side = params.sell_amount !== undefined ? 'sell' : 'buy';
  const asset = side === 'sell' ? sell.value : buy.value;
  const raw = (side === 'sell' ? params.sell_amount : params.buy_amount)!;
  const value = parseDecimal(raw, asset.decimals);
  if (value === null || value === 0n) {
    return fail(
      `${side}_amount must be a positive number with at most ${asset.decimals} decimals, got "${raw}"`,
    );
  }

  const sellMethod = readMethod(
    sell.value.sellDeliveryMethods,
    params.sell_delivery_method,
    'sell_delivery_method',
    sell.value,
    firm,
  );
  if (!sellMethod.ok) return sellMethod;
  const buyMethod = readMethod(
    buy.value.buyDeliveryMethods,
    params.buy_delivery_method,
    'buy_delivery_method',
    buy.value,
    firm,
  );
  if (!buyMethod.ok) return buyMethod;

  const countryCode = params.country_code ?? null;
  if (countryCode !== null) {
    const codes = [...(sell.value.countryCodes ?? []), ...(buy.value.countryCodes ?? [])];
    if (!codes.includes(countryCode)) {
      return fail(
        `country_code ${countryCode} is not served for this pair${codes.length ? `: use ${codes.join(', ')}` : ''}`,
      );
    }
  }

  return {
    ok: true,
    value: {
      sell: sell.value,
      buy: buy.value,
      amount: { side, value },
      sellDeliveryMethod: sellMethod.value,
      buyDeliveryMethod: buyMethod.value,
      countryCode,
    },
  };
}

function readAsset(market: Market, value: string | undefined, name: string): Result<MarketAsset> {
  if (value === undefined) return fail(`${name} is required`);
  const parsed = parseAsset(value);
  if (!parsed.ok) return parsed;
  const asset = findAsset(market, value);
  if (!asset) return fail(`${value} is not traded here: see GET /info`);
  return { ok: true, value: asset };
}

function readMethod(
  methods: { name: string }[] | undefined,
  value: string | undefined,
  name: string,
  asset: MarketAsset,
  firm: boolean,
): Result<string | null> {
  if (value === undefined) {
    if (firm && methods && methods.length > 1) {
      return fail(`${name} is required for ${asset.asset}: one of ${methods.map((m) => m.name).join(', ')}`);
    }
    return { ok: true, value: null };
  }
  if (!methods?.some((m) => m.name === value)) {
    const names = methods?.map((m) => m.name).join(', ');
    return fail(`${name} ${value} is not offered for ${asset.asset}${names ? `: use ${names}` : ''}`);
  }
  return { ok: true, value };
}

/** Units of `sell` for one unit of `buy`, before fees, rounded as it is quoted. */
export function marketPrice(sell: MarketAsset, buy: MarketAsset): Decimal {
  return round(div(parseDecimal(sell.perUsd)!, parseDecimal(buy.perUsd)!), PRICE_DECIMALS);
}

/**
 * Prices a request. The fee is charged in the sell asset, so SEP-38's identities hold:
 * `sell_amount - fee = price × buy_amount` (to the sell asset's decimals) and
 * `total_price = sell_amount / buy_amount`. Rounding never favours the client:
 * buy amounts round down, sell amounts up, and the fee absorbs the dust.
 */
export function priceOf(market: Market, req: PriceRequest): Result<Price> {
  const { sell, buy, amount } = req;
  const price = marketPrice(sell, buy);
  const bps = BigInt(market.feeBps);
  const scale = fromInt(10_000);

  let sellAmount: Decimal;
  let buyAmount: Decimal;
  let net: Decimal;
  if (amount.side === 'sell') {
    sellAmount = amount.value;
    const fee = round(mulDiv(sellAmount, fromInt(bps), scale, 'up'), sell.decimals, 'up');
    buyAmount = round(div(sellAmount - fee, price, 'down'), buy.decimals, 'down');
    if (buyAmount === 0n)
      return fail(`sell_amount ${formatDecimal(sellAmount)} is too small to buy any ${buy.asset}`);
    net = round(mul(price, buyAmount, 'up'), sell.decimals, 'up');
  } else {
    buyAmount = amount.value;
    net = round(mul(price, buyAmount, 'up'), sell.decimals, 'up');
    sellAmount = round(mulDiv(net, scale, scale - fromInt(bps), 'up'), sell.decimals, 'up');
  }
  const fee = sellAmount - net;

  return {
    ok: true,
    value: {
      total_price: formatDecimal(round(div(sellAmount, buyAmount), PRICE_DECIMALS)),
      price: formatDecimal(price),
      sell_amount: formatDecimal(sellAmount, sell.decimals),
      buy_amount: formatDecimal(buyAmount, buy.decimals),
      fee: {
        total: formatDecimal(fee, sell.decimals),
        asset: sell.asset,
        details: [
          {
            name: 'Service fee',
            description: `${market.feeBps / 100}% of the sell amount, plus rounding`,
            amount: formatDecimal(fee, sell.decimals),
          },
        ],
      },
    },
  };
}
