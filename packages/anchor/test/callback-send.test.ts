import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { MemoryCallbackLog, sendCallback, type Fetch } from '../src/callbacks/send.ts';
import { verifyCallback } from '../src/callbacks/sign.ts';

const anchor = Keypair.random();
const base = {
  url: 'https://wallet.example/cb',
  body: '{"transaction":{"id":"t1","status":"completed"}}',
  secret: anchor.secret(),
  sep: 'SEP-31' as const,
  subject: 't1',
  event: 'completed',
  now: () => 1_700_000_000_000,
};

describe('sendCallback', () => {
  it('POSTs the signed body and logs the answer', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetch: Fetch = async (url, init) => {
      seen.push({ url, init });
      return new Response(null, { status: 204 });
    };
    const log = new MemoryCallbackLog();
    const record = await sendCallback({ ...base, log, fetch });

    expect(seen).toHaveLength(1);
    const headers = seen[0]!.init.headers as Record<string, string>;
    expect(seen[0]!.init.body).toBe(base.body);
    expect(headers.signature).toBe(headers['x-stellar-signature']);
    expect(
      verifyCallback(headers.signature!, anchor.publicKey(), base.url, base.body, 1_700_000_000).ok,
    ).toBe(true);
    expect(record).toMatchObject({ id: 1, responseStatus: 204, error: null, event: 'completed' });
    expect(log.list()).toEqual([record]);
  });

  it('logs a refusal without throwing', async () => {
    const log = new MemoryCallbackLog();
    const record = await sendCallback({
      ...base,
      log,
      fetch: async () => new Response('no', { status: 500 }),
    });
    expect(record).toMatchObject({ responseStatus: 500, error: 'The receiver answered 500' });
  });

  it('logs an unreachable receiver without throwing', async () => {
    const log = new MemoryCallbackLog();
    const record = await sendCallback({
      ...base,
      log,
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    expect(record.responseStatus).toBeNull();
    expect(record.error).toMatch(/fetch failed/);
  });
});

describe('MemoryCallbackLog', () => {
  it('lists newest first, keeps at most max and clears', () => {
    const log = new MemoryCallbackLog(2);
    const rec = (event: string) =>
      log.add({
        sep: 'SEP-31',
        subject: 's',
        url: 'u',
        event,
        body: '',
        signature: '',
        at: 0,
        responseStatus: 200,
        error: null,
        durationMs: 0,
      });
    rec('a');
    rec('b');
    rec('c');
    expect(log.list().map((r) => r.event)).toEqual(['c', 'b']);
    log.clear();
    expect(log.list()).toEqual([]);
  });
});
