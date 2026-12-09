import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { errorOf, testConfig } from './helpers.ts';

const config = testConfig();
const USDC = `stellar:USDC:${config.usdcIssuer}`;

async function get(path: string, calls = new MemoryCallStore()) {
  return createApp({ config, calls }).request(path);
}

describe('SEP-38 GET /info', () => {
  it('lists USDC and each fiat currency with delivery methods and countries', async () => {
    const res = await get('/sep38/info');
    expect(res.status).toBe(200);
    const { assets } = (await res.json()) as { assets: Record<string, unknown>[] };
    expect(assets.map((a) => a.asset)).toEqual([USDC, 'iso4217:USD', 'iso4217:PHP', 'iso4217:MXN']);
    expect(assets[0]).toEqual({ asset: USDC });
    expect(assets[2]).toMatchObject({
      country_codes: ['PHL'],
      sell_delivery_methods: [{ name: 'bank_transfer' }],
      buy_delivery_methods: [{ name: 'bank_account' }, { name: 'cash_pickup' }],
    });
  });

  it('needs no token', async () => {
    const calls = new MemoryCallStore();
    await get('/sep38/info', calls);
    expect(calls.list({ sep: 'SEP-38' })[0]).toMatchObject({ status: 200, account: null });
  });
});

describe('SEP-38 GET /prices', () => {
  it('prices every fiat currency for an amount of USDC', async () => {
    const res = await get(`/sep38/prices?sell_asset=${USDC}&sell_amount=100`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      buy_assets: [
        { asset: 'iso4217:USD', price: '1', decimals: 2 },
        { asset: 'iso4217:PHP', price: '0.017167382', decimals: 2 },
        { asset: 'iso4217:MXN', price: '0.0543478261', decimals: 2 },
      ],
    });
  });

  it('prices USDC for an amount of fiat to buy', async () => {
    const res = await get(`/sep38/prices?buy_asset=iso4217:PHP&buy_amount=5000`);
    expect(await res.json()).toEqual({ sell_assets: [{ asset: USDC, price: '0.017167382', decimals: 7 }] });
  });

  it('filters by delivery method and country', async () => {
    const res = await get(`/sep38/prices?sell_asset=${USDC}&sell_amount=1&country_code=MEX`);
    const { buy_assets } = (await res.json()) as { buy_assets: { asset: string }[] };
    expect(buy_assets.map((a) => a.asset)).toEqual(['iso4217:MXN']);
  });

  it('refuses bad requests with 400', async () => {
    for (const query of [
      '',
      `sell_asset=${USDC}&buy_asset=iso4217:PHP&sell_amount=1`,
      `sell_asset=${USDC}`,
      `sell_asset=${USDC}&sell_amount=abc`,
      `sell_asset=${USDC}&sell_amount=1&buy_amount=2`,
      'sell_asset=iso4217:EUR&sell_amount=1',
      'sell_asset=EUR&sell_amount=1',
      `sell_asset=${USDC}&sell_amount=1&sell_delivery_method=cash`,
    ]) {
      expect((await get(`/sep38/prices?${query}`)).status, query).toBe(400);
    }
  });
});

describe('SEP-38 GET /price', () => {
  it('prices a sell amount with total_price, price and the fee', async () => {
    const res = await get(
      `/sep38/price?context=sep31&sell_asset=${USDC}&buy_asset=iso4217:PHP&sell_amount=100`,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      price: '0.017167382',
      sell_amount: '100',
      buy_amount: '5795.87',
      fee: { asset: USDC },
    });
  });

  it('prices a buy amount', async () => {
    const res = await get(`/sep38/price?sell_asset=${USDC}&buy_asset=iso4217:PHP&buy_amount=5000`);
    expect(await res.json()).toMatchObject({ buy_amount: '5000', sell_amount: '86.2682513' });
  });

  it('refuses both amounts, an unknown asset and another context with 400', async () => {
    const both = await get(
      `/sep38/price?sell_asset=${USDC}&buy_asset=iso4217:PHP&sell_amount=1&buy_amount=1`,
    );
    expect(both.status).toBe(400);
    expect(await errorOf(both)).toBe('Send exactly one of sell_amount and buy_amount');
    expect((await get(`/sep38/price?sell_asset=${USDC}&buy_asset=iso4217:EUR&sell_amount=1`)).status).toBe(
      400,
    );
    expect(
      (await get(`/sep38/price?context=sep24&sell_asset=${USDC}&buy_asset=iso4217:PHP&sell_amount=1`)).status,
    ).toBe(400);
  });
});
