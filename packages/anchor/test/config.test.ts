import { Networks } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, TESTNET_USDC_ISSUER } from '../src/config.ts';
import { testEnv } from './helpers.ts';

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
