import { Keypair, Networks } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, TESTNET_HORIZON_URL, TESTNET_USDC_ISSUER } from '../src/config.ts';
import { serverKeypair, testEnv } from './helpers.ts';

describe('loadConfig', () => {
  it('reads a valid environment with testnet defaults', () => {
    const config = loadConfig(testEnv());
    expect(config.homeDomain).toBe('acme.prova.test');
    expect(config.publicUrl).toBe('https://acme.prova.test');
    expect(config.networkPassphrase).toBe(Networks.TESTNET);
    expect(config.port).toBe(8080);
    expect(config.jwtTtlSeconds).toBe(86400);
    expect(config.challengeTtlSeconds).toBe(900);
    expect(config.kycProcessingSeconds).toBe(0);
    expect(config.kycOutcome).toBe('ACCEPTED');
    expect(config.quoteTtlSeconds).toBe(300);
    expect(config.quoteFeeBps).toBe(50);
    expect(config.usdcIssuer).toBe(TESTNET_USDC_ISSUER);
    expect(config.fiatRates).toEqual({ USD: '1', PHP: '58.25', MXN: '18.40' });
  });

  it('reads the KYC settings', () => {
    const config = loadConfig(testEnv({ PROVA_KYC_PROCESSING_SECONDS: '30', PROVA_KYC_OUTCOME: 'REJECTED' }));
    expect(config.kycProcessingSeconds).toBe(30);
    expect(config.kycOutcome).toBe('REJECTED');
  });

  it('refuses unknown KYC outcomes and negative processing times', () => {
    expect(() => loadConfig(testEnv({ PROVA_KYC_OUTCOME: 'MAYBE' }))).toThrow(/ACCEPTED or REJECTED/);
    expect(() => loadConfig(testEnv({ PROVA_KYC_PROCESSING_SECONDS: '-1' }))).toThrow(/non-negative/);
  });

  it('drops a trailing slash from the public URL', () => {
    expect(loadConfig(testEnv({ PROVA_PUBLIC_URL: 'http://localhost:8080/' })).publicUrl).toBe(
      'http://localhost:8080',
    );
  });

  it('defaults the public URL to localhost on the configured port', () => {
    const config = loadConfig(testEnv({ PROVA_PUBLIC_URL: undefined, PORT: '9090' }));
    expect(config.publicUrl).toBe('http://localhost:9090');
    expect(config.homeDomain).toBe('localhost:9090');
  });

  it('reads quote settings and fiat rates', () => {
    const config = loadConfig(
      testEnv({
        PROVA_QUOTE_TTL_SECONDS: '60',
        PROVA_QUOTE_FEE_BPS: '0',
        PROVA_FIAT_RATES: 'NGN:1550, KES=129.5',
      }),
    );
    expect(config.quoteTtlSeconds).toBe(60);
    expect(config.quoteFeeBps).toBe(0);
    expect(config.fiatRates).toEqual({ USD: '1', NGN: '1550', KES: '129.5' });
  });

  it('refuses bad quote settings', () => {
    expect(() => loadConfig(testEnv({ PROVA_FIAT_RATES: 'php:58' }))).toThrow(/PROVA_FIAT_RATES/);
    expect(() => loadConfig(testEnv({ PROVA_FIAT_RATES: 'USD:2' }))).toThrow(/cannot change USD/);
    expect(() => loadConfig(testEnv({ PROVA_QUOTE_FEE_BPS: '10000' }))).toThrow(/below 10000/);
    expect(() => loadConfig(testEnv({ PROVA_USDC_ISSUER: 'GNOPE' }))).toThrow(/PROVA_USDC_ISSUER/);
  });

  it('reads SEP-31 defaults: pay the signing account, 1 to 10000 USDC, deliver at once, no polling', () => {
    const config = loadConfig(testEnv());
    expect(config.receivingAccount).toBe(serverKeypair.publicKey());
    expect(config.sep31MinAmount).toBe('1');
    expect(config.sep31MaxAmount).toBe('10000');
    expect(config.deliverySeconds).toBe(0);
    expect(config.horizonUrl).toBe(TESTNET_HORIZON_URL);
    expect(config.watchPayments).toBe(false);
  });

  it('reads SEP-31 settings', () => {
    const receiver = Keypair.random().publicKey();
    const config = loadConfig(
      testEnv({
        PROVA_RECEIVING_ACCOUNT: receiver,
        PROVA_SEP31_MIN_AMOUNT: '0.5',
        PROVA_SEP31_MAX_AMOUNT: '250.1234567',
        PROVA_DELIVERY_SECONDS: '45',
        PROVA_HORIZON_URL: 'http://localhost:8000/',
        PROVA_WATCH_PAYMENTS: 'yes',
      }),
    );
    expect(config.receivingAccount).toBe(receiver);
    expect(config.sep31MinAmount).toBe('0.5');
    expect(config.sep31MaxAmount).toBe('250.1234567');
    expect(config.deliverySeconds).toBe(45);
    expect(config.horizonUrl).toBe('http://localhost:8000');
    expect(config.watchPayments).toBe(true);
  });

  it('refuses bad SEP-31 settings', () => {
    expect(() => loadConfig(testEnv({ PROVA_RECEIVING_ACCOUNT: 'GNOPE' }))).toThrow(/RECEIVING_ACCOUNT/);
    expect(() => loadConfig(testEnv({ PROVA_SEP31_MIN_AMOUNT: '0' }))).toThrow(/positive amount/);
    expect(() => loadConfig(testEnv({ PROVA_SEP31_MAX_AMOUNT: '1.12345678' }))).toThrow(/7 decimals/);
    expect(() => loadConfig(testEnv({ PROVA_SEP31_MIN_AMOUNT: '50', PROVA_SEP31_MAX_AMOUNT: '10' }))).toThrow(
      /above PROVA_SEP31_MAX_AMOUNT/,
    );
    expect(() => loadConfig(testEnv({ PROVA_WATCH_PAYMENTS: 'sometimes' }))).toThrow(/true or false/);
    expect(() => loadConfig(testEnv({ PROVA_HORIZON_URL: 'not a url' }))).toThrow(/PROVA_HORIZON_URL/);
  });

  it('refuses the public network', () => {
    expect(() => loadConfig(testEnv({ PROVA_NETWORK_PASSPHRASE: Networks.PUBLIC }))).toThrow(/test networks/);
  });

  it('reports every problem at once', () => {
    try {
      loadConfig({ PORT: 'abc', PROVA_SIGNING_SECRET: 'nope', PROVA_JWT_SECRET: 'short' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).problems).toHaveLength(3);
    }
  });
});
