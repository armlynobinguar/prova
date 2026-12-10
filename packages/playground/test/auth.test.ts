import {
  Account,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { challengeProblem, login } from '../src/flow/auth.ts';
import { discover } from '../src/flow/discover.ts';
import { anchorUnderTest } from './anchor.ts';

function challenge(source: Keypair, sequence: string, signer?: Keypair): Transaction {
  const tx = new TransactionBuilder(new Account(source.publicKey(), String(BigInt(sequence) - 1n)), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.manageData({ name: 'x auth', value: 'nonce', source: Keypair.random().publicKey() }),
    )
    .setTimeout(300)
    .build();
  if (signer) tx.sign(signer);
  return tx;
}

describe('login (SEP-10)', () => {
  it('signs the challenge with the test key and keeps the token', async () => {
    const { client, session } = anchorUnderTest();
    await discover(session, client);
    const result = await login(session, client);
    expect(result).toMatchObject({ ok: true });
    expect(session.token).toMatch(/^eyJ/);
    expect(client.exchanges.map((e) => `${e.method} ${e.path.split('?')[0]}`)).toEqual([
      'GET /.well-known/stellar.toml',
      'GET /auth',
      'POST /auth',
    ]);
  });

  it('needs the anchor discovered first', async () => {
    const { client, session } = anchorUnderTest();
    expect(await login(session, client)).toMatchObject({ ok: false, error: /Discover the anchor first/ });
  });
});

describe('challengeProblem', () => {
  const anchor = Keypair.random();

  it('accepts a sequence-0 challenge the anchor signed', () => {
    expect(challengeProblem(challenge(anchor, '0', anchor), anchor.publicKey())).toBeNull();
  });

  it('refuses one from another key, one that could be submitted, or one the anchor did not sign', () => {
    const other = Keypair.random();
    expect(challengeProblem(challenge(other, '0', other), anchor.publicKey())).toMatch(/not the anchor/);
    expect(challengeProblem(challenge(anchor, '5', anchor), anchor.publicKey())).toMatch(/never sign/);
    expect(challengeProblem(challenge(anchor, '0'), anchor.publicKey())).toMatch(/did not sign/);
    expect(challengeProblem(challenge(anchor, '0', other), anchor.publicKey())).toMatch(/did not sign/);
  });
});
