import {
  Account,
  Keypair,
  MuxedAccount,
  Networks,
  TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { serverKeypair, testConfig } from './helpers.ts';

const client = Keypair.random();
const app = () => createApp({ config: testConfig() });

async function challenge(query: string) {
  const res = await app().request(`/auth?${query}`);
  return { status: res.status, body: (await res.json()) as Record<string, string> };
}

describe('SEP-10 GET /auth', () => {
  it('returns a challenge signed by the anchor for the client account', async () => {
    const { status, body } = await challenge(`account=${client.publicKey()}`);
    expect(status).toBe(200);
    expect(body.network_passphrase).toBe(Networks.TESTNET);
    const tx = TransactionBuilder.fromXDR(body.transaction!, Networks.TESTNET) as Transaction;
    expect(tx.source).toBe(serverKeypair.publicKey());
    expect(tx.sequence).toBe('0');
    expect(tx.operations[0]).toMatchObject({
      type: 'manageData',
      name: 'acme.prova.test auth',
      source: client.publicKey(),
    });
    expect(serverKeypair.verify(tx.hash(), tx.signatures[0]!.signature())).toBe(true);
  });

  it('carries an ID memo when asked', async () => {
    const { body } = await challenge(`account=${client.publicKey()}&memo=42`);
    const tx = TransactionBuilder.fromXDR(body.transaction!, Networks.TESTNET) as Transaction;
    expect(tx.memo.value?.toString()).toBe('42');
  });

  it('accepts muxed accounts', async () => {
    const muxed = new MuxedAccount(new Account(client.publicKey(), '0'), '7').accountId();
    expect((await challenge(`account=${muxed}`)).status).toBe(200);
  });

  it.each([
    ['', 'account is required'],
    ['account=GNOPE', 'valid Stellar account'],
    [`account=${client.publicKey()}&memo=abc`, 'ID memo'],
    [`account=${client.publicKey()}&home_domain=elsewhere.test`, 'home_domain must be acme.prova.test'],
    [`account=${client.publicKey()}&client_domain=wallet.test`, 'client_domain is not supported'],
  ])('refuses %s', async (query, message) => {
    const { status, body } = await challenge(query);
    expect(status).toBe(400);
    expect(body.error).toContain(message);
  });

  it('refuses a memo with a muxed account', async () => {
    const muxed = new MuxedAccount(new Account(client.publicKey(), '0'), '7').accountId();
    const { status, body } = await challenge(`account=${muxed}&memo=1`);
    expect(status).toBe(400);
    expect(body.error).toContain('muxed');
  });
});
