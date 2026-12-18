import { Keypair } from '@stellar/stellar-base';
import { describe, expect, it } from 'vitest';
import { judge } from '@prova/checks';
import { ANCHOR, call, checksOf, problems, settle, world } from './world.ts';

async function loggedIn() {
  const w = world();
  await w.playground.run('toml');
  await w.playground.run('auth');
  await settle();
  return { w, signed: w.calls.find((c) => c.route === 'auth' && c.method === 'POST')! };
}

describe('SEP-10 checks', () => {
  it('spots a challenge exchanged twice', async () => {
    const { w, signed } = await loggedIn();
    const again = { ...signed, id: 'again', at: signed.at + 5000 };
    expect(problems([...w.calls, again])).toEqual([
      'auth: This challenge was already exchanged: ask for a new one',
    ]);
  });

  it('lets a challenge that got no answer be sent again', async () => {
    const { w, signed } = await loggedIn();
    const lost = { ...signed, id: 'lost', at: signed.at - 5000, status: 0, responseBody: null };
    expect(
      problems([...w.calls.filter((c) => c.at < signed.at || c.route === 'toml'), lost, signed]),
    ).toEqual([]);
  });

  it('spots a challenge sent after it expired', async () => {
    const { w, signed } = await loggedIn();
    const late = { ...signed, at: signed.at + 16 * 60_000 };
    const before = w.calls.filter((c) => c !== signed);
    expect(problems([...before, late])).toContain('auth: The challenge had already expired when it was sent');
  });

  it('spots a missing client signature and a body that isn’t XDR', async () => {
    const { w, signed } = await loggedIn();
    const challenge = w.calls.find((c) => c.route === 'auth' && c.method === 'GET')!;
    const { transaction } = challenge.responseBody as { transaction: string };
    const unsigned = { ...signed, requestBody: { transaction } };
    const toml = w.calls[0]!;
    expect(checksOf(judge([toml, unsigned]), 'auth')['client-signature']?.ok).toBe(false);
    const junk = { ...signed, requestBody: { transaction: 'junk' } };
    expect(checksOf(judge([toml, junk]), 'auth').challenge?.text).toContain('not valid XDR');
  });

  it('checks the account, and explains a home_domain Prova doesn’t stand in for', () => {
    const ask = (query: string, over = {}) =>
      checksOf(
        judge([call({ sep: 'SEP-10', route: 'auth', url: `${ANCHOR}/auth?${query}`, ...over })]),
        'auth',
      );
    const key = Keypair.random().publicKey();
    expect(ask(`account=${key}`).account?.ok).toBe(true);
    // Another last character breaks the checksum. It must differ: a key can already end in A.
    const broken = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    expect(ask(`account=${broken}`).account?.ok).toBe(false);
    const refused = ask(`account=${key}&home_domain=testanchor.stellar.org`, {
      status: 400,
      responseBody: { error: 'home_domain must be localhost:8080' },
    });
    expect(refused['home-domain']?.text).toContain('PROVA_HOME_DOMAIN=testanchor.stellar.org');
  });
});
