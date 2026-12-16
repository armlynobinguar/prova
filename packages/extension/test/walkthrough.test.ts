import { describe, expect, it } from 'vitest';
import { judge } from '../src/checks/index.ts';
import { headline } from '../src/log/headline.ts';
import { readLog } from '../src/log/rows.ts';
import { checksOf, problems, settle, world } from './world.ts';

describe('a whole transfer, seen through the hooks', () => {
  it('finds nothing wrong with an app that does everything right', async () => {
    const w = world();
    expect(await w.playground.runAll()).toBe(true);
    await settle();
    expect(problems(w.calls)).toEqual([]);

    const judged = judge(w.calls);
    expect(judged.some((j) => j.checks.length === 0)).toBe(false);
    expect(checksOf(judged, 'auth', 'POST')).toMatchObject({
      'client-signature': { ok: true },
      'anchor-signature': { ok: true },
      endpoint: { ok: true },
    });
    expect(checksOf(judged, 'transactions')).toMatchObject({ parties: { ok: true }, quote: { ok: true } });
    expect(checksOf(judged, 'payment')).toMatchObject({
      amount: { ok: true },
      memo: { ok: true },
      destination: { ok: true },
    });

    const log = readLog(w.calls);
    expect(log.marks.map((m) => m.state)).toEqual(Array(5).fill('struck'));
    expect(headline(log)).toMatch(/^\d+ SEP calls, all struck\.$/);
  });

  it('spots a payment one stroop short, and one without its memo', async () => {
    const short = world({}, { payment: 'short' });
    await short.playground.runAll();
    const bare = world({}, { payment: 'no-memo' });
    await bare.playground.runAll();
    await settle();
    expect(problems(short.calls)).toEqual(['payment: Paid 99.9999999, but amount_in is 100']);
    expect(problems(bare.calls)).toEqual(['payment: No memo: the anchor can’t tell whose payment this is']);
  });

  it('spots polling that goes on after the transaction completed, as one folded line', async () => {
    const w = world();
    await w.playground.runAll();
    for (let i = 0; i < 3; i++) {
      w.advance(2);
      await w.playground.run('watch');
      await settle();
    }
    const last = readLog(w.calls).rows.at(-1)!;
    expect(last).toMatchObject({ title: 'Polling after a final status', count: 3, ok: false });
  });

  it.each(['sep10.wrong-network', 'sep10.bad-signature'])(
    'says not to sign the challenge %s hands out',
    async (scenario) => {
      const w = world();
      w.anchor.scenarios.start(scenario);
      await w.playground.run('toml');
      const { publicKey, tx } = await signBlindly(w);
      expect(publicKey).toMatch(/^G/);
      expect(tx.status).toBe(400);
      await settle();
      expect(problems(w.calls).join()).toContain('never signed for this network');
    },
  );
});

/** An app that signs whatever it is given. */
async function signBlindly(w: ReturnType<typeof world>) {
  const { Keypair, TransactionBuilder, Networks } = await import('@stellar/stellar-base');
  const key = Keypair.random();
  const got = await w.host.fetch(`/auth?account=${key.publicKey()}`);
  const { transaction } = (await got.json()) as { transaction: string };
  const signed = TransactionBuilder.fromXDR(transaction, Networks.TESTNET);
  signed.sign(key);
  const tx = await w.host.fetch('/auth', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ transaction: signed.toXDR() }),
  });
  return { publicKey: key.publicKey(), tx };
}
