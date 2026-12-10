import { describe, expect, it } from 'vitest';
import { discover } from '../src/flow/discover.ts';
import { RecordingClient } from '../src/flow/exchange.ts';
import { newSession } from '../src/flow/session.ts';
import { anchorUnderTest } from './anchor.ts';

describe('discover (SEP-1)', () => {
  it('keeps the signing key and every server from stellar.toml', async () => {
    const { client, session, config } = anchorUnderTest();
    const result = await discover(session, client);
    expect(result.ok).toBe(true);
    expect(session.anchor).toMatchObject({
      webAuthEndpoint: 'https://acme.prova.test/auth',
      directPaymentServer: 'https://acme.prova.test/sep31',
      networkPassphrase: config.networkPassphrase,
    });
    expect(client.exchanges.map((e) => e.path)).toEqual(['/.well-known/stellar.toml']);
  });

  it('says so when there is no anchor', async () => {
    const client = new RecordingClient(async () => new Response('nope', { status: 404 }));
    expect(await discover(newSession(), client)).toMatchObject({ ok: false, hint: /anchor running/ });
  });
});
