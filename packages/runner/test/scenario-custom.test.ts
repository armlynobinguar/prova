import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { checkScenario, type CustomScenario } from '../src/setup/scenario.ts';
import { ScenarioError, ScenarioStore } from '../src/setup/scenario-store.ts';
import { runApp, scenarioIds } from '../src/suite.ts';

const slowKyc = {
  id: 'custom.slow-kyc',
  code: 'S12',
  name: 'KYC takes two minutes',
  does: 'keeps every customer PROCESSING for 120 s',
  expect: 'waits, polling now and then',
  steps: [
    { name: 'Slow review', when: { on: 'start' }, do: [{ set: 'kyc', to: { processingSeconds: 120 } }] },
  ],
};

describe('checkScenario', () => {
  it('takes a well-formed scenario and files it under yours', () => {
    const check = checkScenario(slowKyc);
    expect(check).toEqual({ ok: true, scenario: { ...slowKyc, group: 'Your scenarios' } });
  });

  it('takes every kind of trigger and an outage', () => {
    const check = checkScenario({
      ...slowKyc,
      checkAs: 'sep31.anchor-5xx',
      steps: [
        {
          name: 'a',
          when: { on: 'request', path: '/sep31/transactions', method: 'POST', nth: 2 },
          do: [{ outage: { seconds: 30, status: 502 } }],
        },
        {
          name: 'b',
          when: { on: 'status', status: 'pending_receiver' },
          do: [{ set: 'sep31', to: { payout: { status: 'refunded', message: 'x' } } }],
        },
        {
          name: 'c',
          when: { on: 'after', seconds: 5 },
          do: [{ set: 'auth', to: { challengeNetwork: null } }],
        },
        { name: 'd', when: { on: 'start' }, do: [{ set: 'market', to: { declinedPairs: [['a', 'b']] } }] },
      ],
    });
    expect(check.ok).toBe(true);
  });

  it('says every problem, with where it is', () => {
    const check = checkScenario({
      id: 'sep10.jwt-expires',
      code: 'S99',
      name: '',
      does: 'x',
      expect: 'y',
      checkAs: 'nope',
      colour: 'red',
      steps: [
        { name: 'a', when: { on: 'soon' }, do: [] },
        {
          name: 'b',
          when: { on: 'request', path: 'auth' },
          do: [
            { set: 'kyc', to: { speed: 1, processingSeconds: 'slow' } },
            { set: 'weather', to: {} },
          ],
        },
      ],
    });
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.problems).toEqual([
      'id sep10.jwt-expires is a core scenario’s: pick another',
      'code must be one of S1, S10, S12, S38, S31, S24, S6',
      'name must be a sentence',
      'checkAs must name a core scenario, like sep10.jwt-expires',
      'steps[0].when.on must be start, request, status or after',
      'steps[0].do must list at least one action',
      'steps[1].when.path must be a path like /sep31/transactions',
      expect.stringMatching(/^steps\[1\]\.do\[0\]: kyc has no speed\. It has processingSeconds, /),
      'steps[1].do[0]: kyc.processingSeconds must be a number, got string',
      'steps[1].do[1].set must be one of auth, kyc, market, sep31, faults, transfers',
      'colour isn’t part of a scenario',
    ]);
  });
});

describe('ScenarioStore', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'prova-scenarios-'));

  it('saves, lists and deletes', async () => {
    const store = new ScenarioStore(dir());
    expect(await store.list()).toEqual({ scenarios: [], broken: [] });
    await store.save(slowKyc);
    expect((await store.runnable()).map((s) => s.id)).toEqual(['custom.slow-kyc']);
    expect(await store.remove('custom.slow-kyc')).toBe(true);
    expect(await store.remove('custom.slow-kyc')).toBe(false);
    expect(await store.remove('../settings')).toBe(false);
  });

  it('refuses to save one that doesn’t hold', async () => {
    await expect(new ScenarioStore(dir()).save({ ...slowKyc, steps: 'none' })).rejects.toBeInstanceOf(
      ScenarioError,
    );
  });

  it('lists files that aren’t scenarios, and why', async () => {
    const store = new ScenarioStore(dir());
    mkdirSync(store.dir, { recursive: true });
    writeFileSync(join(store.dir, 'half.json'), '{"id":');
    writeFileSync(join(store.dir, 'other.name.json'), JSON.stringify(slowKyc));
    const { broken } = await store.list();
    expect(broken.map((b) => b.file)).toEqual(['half.json', 'other.name.json']);
    expect(broken[1]!.problems[0]).toMatch(/name the file custom\.slow-kyc\.json/);
  });
});

describe('running your scenarios', () => {
  const mine = checkScenario(slowKyc);
  if (!mine.ok) throw new Error('fixture');
  const borrowed: CustomScenario = {
    ...mine.scenario,
    id: 'custom.short-tokens',
    code: 'S10',
    checkAs: 'sep10.jwt-expires',
    steps: [
      { name: 'Tokens last 30 s', when: { on: 'start' }, do: [{ set: 'auth', to: { jwtTtlSeconds: 30 } }] },
    ],
  };

  it('lists them after the core ones', () => {
    expect(scenarioIds([mine.scenario]).at(-1)).toBe('custom.slow-kyc');
    expect(scenarioIds([mine.scenario])).toHaveLength(15);
  });

  it('runs them, judged by the check they borrow or by finishing cleanly', async () => {
    const report = await runApp(demoApp(), {
      scenarios: [mine.scenario, borrowed],
      only: ['custom.slow-kyc', 'custom.short-tokens'],
    });
    const [slow, short] = report.results;
    expect(slow).toMatchObject({
      id: 'custom.slow-kyc',
      custom: true,
      group: 'Your scenarios',
      verdict: 'struck',
    });
    expect(slow!.evidence.steps[0]!.did).toEqual(['kyc.processingSeconds = 120']);
    // The demo app doesn't log in again, so the token check refuses it here too.
    expect(short).toMatchObject({ id: 'custom.short-tokens', verdict: 'refused' });
  });
});
