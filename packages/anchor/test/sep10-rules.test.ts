import { Keypair, Networks, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { impostorKey } from '../src/sep10/challenge.ts';
import { defaultAuthRules, FUTURENET_PASSPHRASE } from '../src/sep10/rules.ts';
import { errorOf, login, serverKeypair, testConfig } from './helpers.ts';

const config = testConfig();
const client = Keypair.random();

const claims = (token: string) => JSON.parse(atob(token.split('.')[1]!)) as { iat: number; exp: number };

async function challenge(app: ReturnType<typeof createApp>) {
  const res = await app.request(`/auth?account=${client.publicKey()}`);
  return (await res.json()) as { transaction: string; network_passphrase: string; error?: string };
}

describe('SEP-10 auth rules', () => {
  it('issues tokens for the lifetime the rules hold at login', async () => {
    const auth = defaultAuthRules({ jwtTtlSeconds: 60 });
    const app = createApp({ config, auth });
    const short = claims(await login(app, client));
    expect(short.exp - short.iat).toBe(60);

    auth.jwtTtlSeconds = 3600;
    const long = claims(await login(app, Keypair.random()));
    expect(long.exp - long.iat).toBe(3600);
  });

  it('builds the challenge for another network but names its own', async () => {
    const app = createApp({ config, auth: defaultAuthRules({ challengeNetwork: FUTURENET_PASSPHRASE }) });
    const body = await challenge(app);
    expect(body.network_passphrase).toBe(Networks.TESTNET);
    const tx = TransactionBuilder.fromXDR(body.transaction, FUTURENET_PASSPHRASE) as Transaction;
    // Signed for futurenet: the signature checks out against that network's hash, not testnet's.
    expect(serverKeypair.verify(tx.hash(), tx.signatures[0]!.signature())).toBe(true);
    const asTestnet = TransactionBuilder.fromXDR(body.transaction, Networks.TESTNET) as Transaction;
    expect(serverKeypair.verify(asTestnet.hash(), asTestnet.signatures[0]!.signature())).toBe(false);
  });

  it('refuses a login signed for the wrong network', async () => {
    const app = createApp({ config, auth: defaultAuthRules({ challengeNetwork: FUTURENET_PASSPHRASE }) });
    const body = await challenge(app);
    const tx = TransactionBuilder.fromXDR(body.transaction, FUTURENET_PASSPHRASE);
    tx.sign(client);
    const res = await app.request('/auth', {
      method: 'POST',
      body: JSON.stringify({ transaction: tx.toXDR() }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
  });

  it('never builds a challenge for the public network', async () => {
    const app = createApp({ config, auth: defaultAuthRules({ challengeNetwork: Networks.PUBLIC }) });
    const res = await app.request(`/auth?account=${client.publicKey()}`);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain('public network');
  });

  it('signs with a key that is not the SIGNING_KEY', async () => {
    const app = createApp({ config, auth: defaultAuthRules({ wrongSigningKey: true }) });
    const tx = TransactionBuilder.fromXDR(
      (await challenge(app)).transaction,
      Networks.TESTNET,
    ) as Transaction;
    expect(tx.source).not.toBe(serverKeypair.publicKey());
    expect(serverKeypair.verify(tx.hash(), tx.signatures[0]!.signature())).toBe(false);
    expect(impostorKey().verify(tx.hash(), tx.signatures[0]!.signature())).toBe(true);
  });

  it('goes back to the real key once the rule is off', async () => {
    const auth = defaultAuthRules({ wrongSigningKey: true });
    const app = createApp({ config, auth });
    auth.wrongSigningKey = false;
    const tx = TransactionBuilder.fromXDR(
      (await challenge(app)).transaction,
      Networks.TESTNET,
    ) as Transaction;
    expect(tx.source).toBe(serverKeypair.publicKey());
  });
});
