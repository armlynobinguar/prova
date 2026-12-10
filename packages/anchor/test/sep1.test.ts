import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MemoryCallStore } from '../src/calls/store.ts';
import { serverKeypair, testConfig } from './helpers.ts';

function field(toml: string, key: string): string | undefined {
  return toml.match(new RegExp(`^${key}="([^"]*)"$`, 'm'))?.[1];
}

describe('SEP-1 stellar.toml', () => {
  it('serves the signing key, network and web auth endpoint', async () => {
    const res = await createApp({ config: testConfig() }).request('/.well-known/stellar.toml');
    expect(res.status).toBe(200);
    const toml = await res.text();
    expect(field(toml, 'SIGNING_KEY')).toBe(serverKeypair.publicKey());
    expect(field(toml, 'NETWORK_PASSPHRASE')).toBe('Test SDF Network ; September 2015');
    expect(field(toml, 'WEB_AUTH_ENDPOINT')).toBe('https://acme.prova.test/auth');
  });

  it('points to the SEP-12 and SEP-38 servers', async () => {
    const toml = await (
      await createApp({ config: testConfig() }).request('/.well-known/stellar.toml')
    ).text();
    expect(field(toml, 'KYC_SERVER')).toBe('https://acme.prova.test/sep12');
    expect(field(toml, 'ANCHOR_QUOTE_SERVER')).toBe('https://acme.prova.test/sep38');
    expect(field(toml, 'DIRECT_PAYMENT_SERVER')).toBe('https://acme.prova.test/sep31');
  });

  it('lists the USDC it quotes', async () => {
    const config = testConfig();
    const toml = await (await createApp({ config }).request('/.well-known/stellar.toml')).text();
    expect(toml).toContain('[[CURRENCIES]]');
    expect(field(toml, 'code')).toBe('USDC');
    expect(field(toml, 'issuer')).toBe(config.usdcIssuer);
  });

  it('is plain text and readable cross-origin', async () => {
    const res = await createApp({ config: testConfig() }).request('/.well-known/stellar.toml');
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('is recorded as a SEP-1 call', async () => {
    const calls = new MemoryCallStore();
    await createApp({ config: testConfig(), calls }).request('/.well-known/stellar.toml');
    expect(calls.list()[0]).toMatchObject({ sep: 'SEP-1', status: 200 });
  });
});
