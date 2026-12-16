import { Keypair, WebAuth } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { login, serverKeypair, testConfig } from './helpers.ts';

const standIn = testConfig({ PROVA_HOME_DOMAIN: 'testanchor.stellar.org' });

describe('PROVA_HOME_DOMAIN', () => {
  it('defaults to the public URL’s host', () => {
    const config = testConfig();
    expect(config.homeDomain).toBe('acme.prova.test');
    expect(config.webAuthDomain).toBe('acme.prova.test');
  });

  it('names the anchor Prova stands in for, and passes a wallet’s own check', async () => {
    const client = Keypair.random();
    const res = await createApp({ config: standIn }).request(
      `/auth?account=${client.publicKey()}&home_domain=testanchor.stellar.org`,
    );
    const body = (await res.json()) as { transaction: string; network_passphrase: string };
    const read = WebAuth.readChallengeTx(
      body.transaction,
      serverKeypair.publicKey(),
      body.network_passphrase,
      'testanchor.stellar.org',
      'acme.prova.test',
    );
    expect(read.clientAccountID).toBe(client.publicKey());
  });

  it('still trades a signed challenge for a token', async () => {
    expect(await login(createApp({ config: standIn }), Keypair.random())).toMatch(/^eyJ/);
  });

  it('refuses a URL where a domain belongs', () => {
    expect(() => testConfig({ PROVA_HOME_DOMAIN: 'https://testanchor.stellar.org' })).toThrow(/bare domain/);
  });
});
