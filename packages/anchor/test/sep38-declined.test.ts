import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { marketFromConfig } from '../src/sep38/market.ts';
import { errorOf, testConfig } from './helpers.ts';

const config = testConfig();
const USDC = `stellar:USDC:${config.usdcIssuer}`;
const PHP = 'iso4217:PHP';

function setup() {
  const market = marketFromConfig(config);
  market.declinedPairs = [[USDC, PHP]];
  return { market, app: createApp({ config, market }) };
}

describe('declined SEP-38 pairs', () => {
  it('drops the pair from /prices but keeps the others', async () => {
    const { app } = setup();
    const res = await app.request(`/sep38/prices?sell_asset=${USDC}&sell_amount=100`);
    const { buy_assets } = (await res.json()) as { buy_assets: { asset: string }[] };
    expect(buy_assets.map((a) => a.asset)).toEqual(['iso4217:USD', 'iso4217:MXN']);
  });

  it('declines it whichever way round it is asked', async () => {
    const { app } = setup();
    const res = await app.request(`/sep38/prices?sell_asset=${PHP}&sell_amount=1000`);
    const { buy_assets } = (await res.json()) as { buy_assets: { asset: string }[] };
    expect(buy_assets).toEqual([]);
  });

  it('refuses a price for it, saying the pair is the problem', async () => {
    const { app } = setup();
    const res = await app.request(
      `/sep38/price?sell_asset=${USDC}&buy_asset=${PHP}&sell_amount=100&context=sep31`,
    );
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe(`Prova has no price for ${USDC} to ${PHP} right now`);
  });

  it('still lists both assets in /info', async () => {
    const { app } = setup();
    const { assets } = (await (await app.request('/sep38/info')).json()) as { assets: { asset: string }[] };
    expect(assets.map((a) => a.asset)).toContain(PHP);
  });

  it('prices it again once the scenario lets go', async () => {
    const { app, market } = setup();
    market.declinedPairs = [];
    const res = await app.request(
      `/sep38/price?sell_asset=${USDC}&buy_asset=${PHP}&sell_amount=100&context=sep31`,
    );
    expect(res.status).toBe(200);
  });
});
