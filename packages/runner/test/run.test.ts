import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { runScenario } from '../src/run.ts';
import type { AppUnderTest } from '../src/types.ts';

const tomlReader: AppUnderTest = {
  name: 'toml reader',
  async run(ctx) {
    const res = await ctx.fetch(`${ctx.baseUrl}/.well-known/stellar.toml`);
    ctx.note('told-user', `toml ${res.status}`);
  },
};

describe('runScenario', () => {
  it('keeps everything that happened in order, each thing once', async () => {
    const { evidence: ev } = await runScenario(demoApp(), 'sep10.jwt-expires');
    const order = ev.order!;
    expect(new Set(order).size).toBe(order.length);
    expect(order.length).toBe(
      ev.calls.length +
        ev.steps.length +
        ev.callbacks.length +
        ev.payments.length +
        ev.notes.length +
        ev.warps.length,
    );
    expect(order[0]).toBe('step:0');
    const login = ev.calls.find((c) => c.method === 'POST' && c.path === '/auth')!;
    expect(order[order.indexOf(`call:${login.id}`) + 1]).toBe('warp:0');
  });

  it('puts a payment before the callbacks it causes', async () => {
    const { evidence: ev } = await runScenario(demoApp(), 'sep31.refund');
    const order = ev.order!;
    const paid = order.indexOf(`payment:${ev.payments[0]!.payment.id}`);
    const told = ev.callbacks.find((c) => c.event === 'pending_receiver')!;
    expect(paid).toBeGreaterThan(-1);
    expect(order.indexOf(`callback:${told.id}`)).toBeGreaterThan(paid);
  });

  it('records the app’s calls and notes as evidence', async () => {
    const run = await runScenario(tomlReader, 'sep1.toml');
    expect(run.scenario.id).toBe('sep1.toml');
    expect(run.evidence.calls.map((c) => `${c.method} ${c.path} ${c.status}`)).toEqual([
      'GET /.well-known/stellar.toml 200',
    ]);
    expect(run.evidence.notes.map((n) => n.detail)).toEqual(['toml 200']);
    expect(run.evidence.error).toBeNull();
  });

  it('records the steps the scenario fired', async () => {
    const run = await runScenario(tomlReader, 'sep10.jwt-expires');
    expect(run.evidence.steps.map((s) => s.step)).toEqual(['Tokens last 60 s']);
  });

  it('keeps what the app threw', async () => {
    const run = await runScenario(
      {
        name: 'thrower',
        async run() {
          throw new Error('boom');
        },
      },
      'sep1.toml',
    );
    expect(run.evidence.error).toBe('boom');
  });

  it('stops an app that never finishes', async () => {
    const run = await runScenario(
      {
        name: 'spinner',
        async run(ctx) {
          for (;;) await ctx.sleep(1_000);
        },
      },
      'sep1.toml',
      { timeoutMs: 200 },
    );
    expect(run.evidence.timedOut).toBe(true);
  });

  it('refuses an unknown scenario', async () => {
    await expect(runScenario(tomlReader, 'nope')).rejects.toThrow(/No scenario called nope/);
  });

  it('lets payments through ctx.pay without recording them as app calls', async () => {
    const run = await runScenario(
      {
        name: 'payer',
        async run(ctx) {
          const record = await ctx.pay({
            to: 'GDUKMGUGDZQK6YHYA5Z6AY2G4XDSZPSZ3SW5UN3ARVMO6QSRDWP5YLEX',
            amount: '1',
            memo: '1',
          });
          ctx.note('paid', record.outcome);
        },
      },
      'sep31.happy-path',
    );
    expect(run.evidence.calls).toEqual([]);
    expect(run.evidence.payments).toHaveLength(1);
    expect(run.evidence.notes[0]?.detail).toBe('unmatched');
  });
});
