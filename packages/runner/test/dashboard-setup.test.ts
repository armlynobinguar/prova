import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Jobs } from '../src/dashboard/jobs.ts';
import { dataRoutes } from '../src/dashboard/routes.ts';
import type { ScenarioCatalog, SettingsView } from '../src/dashboard/types.ts';
import { demoApp } from '../src/demo/app.ts';
import { RunStore } from '../src/runs/store.ts';
import { readSetup } from '../src/setup/load.ts';
import { ScenarioStore } from '../src/setup/scenario-store.ts';
import { SettingsStore } from '../src/setup/settings-store.ts';

let dir: string;
let store: RunStore;
let jobs: Jobs;
let app: ReturnType<typeof dataRoutes>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prova-setup-'));
  const prova = join(dir, '.prova');
  store = new RunStore(join(prova, 'runs'));
  jobs = new Jobs({ store, cwd: dir, load: async () => demoApp(), setup: () => readSetup(dir) });
  app = dataRoutes({
    store,
    jobs,
    app: { name: 'Demo', command: 'prova run --demo' },
    setup: { settings: new SettingsStore(prova), scenarios: new ScenarioStore(prova) },
  });
});
afterEach(async () => {
  await jobs.settled();
  rmSync(dir, { recursive: true, force: true });
});

const send = (method: string, path: string, body: unknown) =>
  app.request(path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const json = async <T>(path: string) => (await (await app.request(path)).json()) as T;

const calm = {
  id: 'custom.calm',
  code: 'S1',
  name: 'Nothing happens',
  does: 'runs the anchor as it is',
  expect: 'finishes',
  steps: [],
};

describe('scenarios in the dashboard', () => {
  it('checks, saves, lists, runs and deletes one you wrote', async () => {
    expect(await (await send('POST', '/scenarios/check', calm)).json()).toEqual({ ok: true, problems: [] });
    expect((await send('PUT', '/scenarios/custom.calm', calm)).status).toBe(200);
    const { scenarios } = await json<ScenarioCatalog>('/scenarios.json');
    expect(scenarios).toHaveLength(15);
    expect(scenarios.at(-1)).toMatchObject({ id: 'custom.calm', custom: true });

    expect((await send('POST', '/runs', { only: ['custom.calm'] })).status).toBe(202);
    await jobs.settled();
    const [run] = (await store.list()).runs;
    expect(run!.outcomes).toMatchObject([{ id: 'custom.calm', verdict: 'struck' }]);

    expect((await app.request('/scenarios/custom.calm', { method: 'DELETE' })).status).toBe(204);
    expect((await app.request('/scenarios/custom.calm', { method: 'DELETE' })).status).toBe(404);
  });

  it('says what is wrong instead of saving', async () => {
    const check = (await (await send('POST', '/scenarios/check', { ...calm, code: 'S9' })).json()) as {
      problems: string[];
    };
    expect(check.problems).toEqual(['code must be one of S1, S10, S12, S38, S31, S24, S6']);
    const res = await send('PUT', '/scenarios/custom.calm', { ...calm, steps: 'none' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ problems: ['steps must be a list, even an empty one'] });
    expect((await send('PUT', '/scenarios/custom.other', calm)).status).toBe(400);
  });
});

describe('settings in the dashboard', () => {
  it('shows the defaults, saves a change and runs with it', async () => {
    const before = await json<SettingsView>('/settings.json');
    expect(before.values).toEqual({});
    expect(before.specs.map((s) => s.key)).toContain('PROVA_KYC_OUTCOME');

    const saved = await send('PUT', '/settings', { PROVA_KYC_OUTCOME: 'REJECTED' });
    expect(((await saved.json()) as SettingsView).values).toEqual({ PROVA_KYC_OUTCOME: 'REJECTED' });

    await send('POST', '/runs', { only: ['sep31.happy-path'] });
    await jobs.settled();
    const [summary] = (await store.list()).runs;
    const run = await store.get(summary!.id);
    expect(run!.settings).toEqual({ PROVA_KYC_OUTCOME: 'REJECTED' });
    // Every customer rejected: the happy path can't happen.
    expect(summary!.outcomes[0]!.verdict).toBe('refused');
  });

  it('refuses settings that don’t hold, with every problem', async () => {
    const res = await send('PUT', '/settings', { PROVA_QUOTE_TTL_SECONDS: '0', PROVA_FOO: '1' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { problems: string[] }).problems).toHaveLength(2);
  });

  it('shows Prova’s own and changes nothing without a setup folder', async () => {
    const viewer = dataRoutes({ store, jobs: null, app: null });
    expect(
      ((await (await viewer.request('/scenarios.json')).json()) as ScenarioCatalog).scenarios,
    ).toHaveLength(14);
    const put = await viewer.request('/settings', { method: 'PUT', body: '{}' });
    expect(put.status).toBe(409);
  });
});
