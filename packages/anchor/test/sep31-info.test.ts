import { describe, expect, it } from 'vitest';
import { call } from './helpers.ts';
import { sep31Setup } from './sep31-helpers.ts';

describe('SEP-31 GET /info', () => {
  it('describes USDC with its limits, quotes and the SEP-12 types it needs, without a token', async () => {
    const { app } = await sep31Setup();
    const res = await call(app, 'GET', '/sep31/info', null);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { receive: Record<string, Record<string, unknown>> };
    expect(body.receive.USDC).toMatchObject({
      enabled: true,
      quotes_supported: true,
      quotes_required: false,
      min_amount: 1,
      max_amount: 10000,
      fee_percent: 0.5,
      sep12: {
        sender: { types: { 'sep31-sender': {} } },
        receiver: { types: { 'sep31-receiver': {} } },
      },
    });
  });

  it('follows the live rules', async () => {
    const { app, sep31 } = await sep31Setup();
    sep31.quotesRequired = true;
    sep31.maxAmount = '500';
    const body = (await (await call(app, 'GET', '/sep31/info', null)).json()) as {
      receive: { USDC: { quotes_required: boolean; max_amount: number } };
    };
    expect(body.receive.USDC.quotes_required).toBe(true);
    expect(body.receive.USDC.max_amount).toBe(500);
  });
});
