import { Keypair } from '@stellar/stellar-sdk';
import { loadConfig, type AnchorConfig } from '../src/config.ts';

export const serverKeypair = Keypair.random();

export function testEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    PROVA_PUBLIC_URL: 'https://acme.prova.test',
    PROVA_SIGNING_SECRET: serverKeypair.secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
    ...overrides,
  };
}

export function testConfig(overrides: Record<string, string | undefined> = {}): AnchorConfig {
  return loadConfig(testEnv(overrides));
}
