import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import type { createApp } from '../src/app.ts';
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

type App = ReturnType<typeof createApp>;

/** Logs in over SEP-10 and returns the JWT. `query` can add a memo or swap the account. */
export async function login(
  app: App,
  client: Keypair,
  query = `account=${client.publicKey()}`,
): Promise<string> {
  const challenge = (await (await app.request(`/auth?${query}`)).json()) as {
    transaction: string;
    network_passphrase: string;
  };
  const tx = TransactionBuilder.fromXDR(challenge.transaction, challenge.network_passphrase);
  tx.sign(client);
  const res = await app.request('/auth', {
    method: 'POST',
    body: JSON.stringify({ transaction: tx.toXDR() }),
    headers: { 'content-type': 'application/json' },
  });
  return ((await res.json()) as { token: string }).token;
}

/** Sends a JSON request with a bearer token. */
export function call(app: App, method: string, path: string, token: string | null, body?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.request(path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

export async function errorOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: string }).error;
}
