import { describe, expect, it } from 'vitest';
import { Playground } from '../src/flow/runner.ts';
import { STEPS } from '../src/flow/steps.ts';
import { anchorUnderTest } from './anchor.ts';

function playground(options = {}) {
  const a = anchorUnderTest();
  return { ...a, pg: new Playground(a.client, options, { sleep: async () => {} }) };
}

describe('Playground', () => {
  it('runs the whole walkthrough to completed against a real anchor', async () => {
    const { pg, client } = playground();
    expect(await pg.runAll()).toBe(true);
    expect(STEPS.every((s) => pg.status[s.id].state === 'done')).toBe(true);
    expect(pg.session.statuses.at(-1)).toBe('completed');
    expect(new Set(client.exchanges.map((e) => e.step))).toEqual(new Set(STEPS.map((s) => s.id)));
  });

  it('marks the quote skipped for a USDC payout and still completes', async () => {
    const { pg } = playground({ payout: 'usdc' });
    expect(await pg.runAll()).toBe(true);
    expect(pg.status.quote.state).toBe('skipped');
  });

  it('stops at the first failing step', async () => {
    const { pg } = playground({ payment: 'short' });
    expect(await pg.runAll()).toBe(false);
    expect(pg.status.pay.state).toBe('failed');
    expect(pg.status.watch.state).toBe('idle');
    expect(pg.nextStep()).toBe('pay');
  });

  it('runs steps only in order', async () => {
    const { pg } = playground();
    expect(pg.canRun('toml')).toBe(true);
    expect(pg.canRun('auth')).toBe(false);
    expect(await pg.run('quote')).toMatchObject({ ok: false, error: /before this one/ });
  });

  it('rerunning a step resets the ones after it', async () => {
    const { pg } = playground();
    await pg.runAll();
    await pg.run('sender');
    expect(pg.status.sender.state).toBe('done');
    expect(pg.status.receiver.state).toBe('idle');
    expect(pg.nextStep()).toBe('receiver');
  });

  it('starts over with a new key and a clean log', async () => {
    const { pg, client } = playground();
    await pg.run('toml');
    const key = pg.session.keypair.publicKey();
    pg.reset({ amount: '25' });
    expect(pg.session.keypair.publicKey()).not.toBe(key);
    expect(pg.session.options.amount).toBe('25');
    expect(pg.status.toml.state).toBe('idle');
    expect(client.exchanges).toHaveLength(0);
  });

  it('tells listeners when steps change', async () => {
    const { pg } = playground();
    let changes = 0;
    pg.onChange(() => changes++);
    await pg.run('toml');
    expect(changes).toBe(2);
  });

  it('turns a network failure into a step failure', async () => {
    const { pg } = playground();
    (pg.client as unknown as { fetch: unknown }).fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await pg.run('toml')).toMatchObject({ ok: false, error: /Failed to fetch/ });
    expect(pg.running).toBe(false);
  });
});
