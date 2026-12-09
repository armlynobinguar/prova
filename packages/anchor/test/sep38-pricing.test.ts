import { describe, expect, it } from 'vitest';
import { parseDecimal } from '../src/sep38/decimal.ts';
import { marketFromConfig } from '../src/sep38/market.ts';
import { priceOf, readPriceRequest, type Price, type PriceParams } from '../src/sep38/pricing.ts';
import { testConfig } from './helpers.ts';

const config = testConfig();
const USDC = `stellar:USDC:${config.usdcIssuer}`;
const d = (s: string) => parseDecimal(s)!;

function quote(params: PriceParams, market = marketFromConfig(config)): Price {
  const req = readPriceRequest(market, params, false);
  if (!req.ok) throw new Error(req.error);
  const price = priceOf(market, req.value);
  if (!price.ok) throw new Error(price.error);
  return price.value;
}

function error(params: PriceParams, firm = false): string {
  const req = readPriceRequest(marketFromConfig(config), params, firm);
  return req.ok ? 'ok' : req.error;
}

/** |a - b| ≤ tolerance, on exact decimals. */
function near(a: bigint, b: bigint, tolerance: string) {
  const diff = a > b ? a - b : b - a;
  expect(diff <= d(tolerance), `${a} vs ${b}`).toBe(true);
}

describe('SEP-38 pricing', () => {
  it('sells an exact amount of USDC for PHP, fee in USDC', () => {
    const p = quote({ sell_asset: USDC, buy_asset: 'iso4217:PHP', sell_amount: '100' });
    expect(p.sell_amount).toBe('100');
    expect(p.price).toBe('0.017167382');
    expect(p.buy_amount).toBe('5795.87');
    expect(p.fee.asset).toBe(USDC);
    expect(Number(p.fee.total)).toBeGreaterThanOrEqual(0.5);
    // sell_amount - fee = price × buy_amount, to the sell asset's decimals
    near(d(p.sell_amount) - d(p.fee.total), (d(p.price) * d(p.buy_amount)) / 10n ** 18n, '0.0000001');
    // sell_amount = total_price × buy_amount
    near(d(p.sell_amount), (d(p.total_price) * d(p.buy_amount)) / 10n ** 18n, '0.0001');
  });

  it('buys an exact amount of PHP and works out the USDC to sell', () => {
    const p = quote({ sell_asset: USDC, buy_asset: 'iso4217:PHP', buy_amount: '5000' });
    expect(p.buy_amount).toBe('5000');
    expect(p.sell_amount).toBe('86.2682513');
    near(d(p.sell_amount) - d(p.fee.total), (d(p.price) * d(p.buy_amount)) / 10n ** 18n, '0.0000001');
  });

  it('sells fiat for USDC', () => {
    const p = quote({ sell_asset: 'iso4217:USD', buy_asset: USDC, sell_amount: '100' });
    expect(p).toMatchObject({ price: '1', sell_amount: '100', buy_amount: '99.5', fee: { total: '0.5' } });
  });

  it('charges nothing at a zero fee', () => {
    const market = { ...marketFromConfig(config), feeBps: 0 };
    const p = quote({ sell_asset: USDC, buy_asset: 'iso4217:USD', sell_amount: '10' }, market);
    expect(p).toMatchObject({ buy_amount: '10', total_price: '1', fee: { total: '0' } });
  });

  it('uses a rate moved by a scenario', () => {
    const market = marketFromConfig(config);
    market.assets.find((a) => a.asset === 'iso4217:PHP')!.perUsd = '50';
    expect(quote({ sell_asset: USDC, buy_asset: 'iso4217:PHP', sell_amount: '100' }, market).buy_amount).toBe(
      '4975',
    );
  });

  it('refuses an amount too small to buy anything', () => {
    const market = marketFromConfig(config);
    const req = readPriceRequest(
      market,
      { sell_asset: 'iso4217:PHP', buy_asset: USDC, sell_amount: '1' },
      false,
    );
    expect(req.ok && priceOf(market, req.value)).toMatchObject({ ok: true });
    const tiny = readPriceRequest(
      market,
      { sell_asset: USDC, buy_asset: 'iso4217:PHP', sell_amount: '0.0000001' },
      false,
    );
    expect(tiny.ok && priceOf(market, tiny.value)).toMatchObject({ ok: false });
  });
});

describe('SEP-38 request validation', () => {
  const base = { sell_asset: USDC, buy_asset: 'iso4217:PHP', sell_amount: '100' };

  it('needs both assets, traded here, and not fiat for fiat', () => {
    expect(error({ ...base, sell_asset: undefined })).toBe('sell_asset is required');
    expect(error({ ...base, buy_asset: 'PHP' })).toContain('not a SEP-38 asset');
    expect(error({ ...base, buy_asset: 'iso4217:EUR' })).toContain('not traded here');
    expect(error({ ...base, sell_asset: 'iso4217:USD' })).toContain('does not trade');
  });

  it('needs exactly one well-formed amount', () => {
    expect(error({ ...base, buy_amount: '5' })).toBe('Send exactly one of sell_amount and buy_amount');
    expect(error({ ...base, sell_amount: undefined })).toBe('Send exactly one of sell_amount and buy_amount');
    expect(error({ ...base, sell_amount: '0' })).toContain('positive');
    expect(error({ ...base, sell_amount: '-5' })).toContain('positive');
    expect(error({ ...base, sell_amount: '1.00000001' })).toContain('at most 7 decimals');
    expect(error({ sell_asset: 'iso4217:PHP', buy_asset: USDC, sell_amount: '1.005' })).toContain(
      '2 decimals',
    );
  });

  it('checks context, delivery methods and country codes', () => {
    expect(error(base)).toBe('ok');
    expect(error({ ...base, context: 'sep6' })).toContain('sep31');
    expect(error(base, true)).toContain('context is required');
    expect(error({ ...base, context: 'sep31' }, true)).toContain('buy_delivery_method is required');
    expect(error({ ...base, context: 'sep31', buy_delivery_method: 'cash_pickup' }, true)).toBe('ok');
    expect(error({ ...base, buy_delivery_method: 'pigeon' })).toContain('not offered');
    expect(error({ ...base, sell_delivery_method: 'bank_transfer' })).toContain('not offered');
    expect(error({ ...base, country_code: 'PHL' })).toBe('ok');
    expect(error({ ...base, country_code: 'MEX' })).toContain('not served');
  });
});
