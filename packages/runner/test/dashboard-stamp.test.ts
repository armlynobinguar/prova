import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { dataRoutes } from '../src/dashboard/routes.ts';
import type { DashboardStatus } from '../src/dashboard/types.ts';
import { demoApp } from '../src/demo/app.ts';
import { RunStore } from '../src/runs/store.ts';
import type { StoredRun } from '../src/runs/types.ts';
import { stampSigned } from '../src/stamp/attach.ts';
import { runApp } from '../src/suite.ts';
import { fakeHorizon } from './stamp-fake.ts';

async function setup(sign: boolean) {
  const store = new RunStore(mkdtempSync(join(tmpdir(), 'prova-dstamp-')));
  const run = await store.save(
    await runApp(demoApp(), { only: ['sep1.toml'] }),
    { source: 'cli', commit: null },
    sign ? Keypair.random() : undefined,
  );
  const horizon = fakeHorizon();
  const key = Keypair.random();
  const app = dataRoutes({
    store,
    jobs: null,
    app: null,
    stamp: async (r) => (await stampSigned(r, key, horizon.options)).stamp,
  });
  return { store, run, app };
}

describe('stamping from the dashboard', () => {
  it('stamps a kept run and keeps the stamp', async () => {
    const { store, run, app } = await setup(true);
    expect(((await (await app.request('/status.json')).json()) as DashboardStatus).canStamp).toBe(true);
    const res = await app.request(`/runs/${run.id}/stamp`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as StoredRun).stamp?.ledger).toBe(1001);
    const [summary] = (await store.list()).runs;
    expect(summary!.seal?.stamp?.ledger).toBe(1001);
  });

  it('says why it can’t', async () => {
    const { run, app } = await setup(false);
    const unsigned = await app.request(`/runs/${run.id}/stamp`, { method: 'POST' });
    expect(unsigned.status).toBe(400);
    expect((await app.request('/runs/20990101T000000000Z-000000/stamp', { method: 'POST' })).status).toBe(
      404,
    );
    const without = dataRoutes({ store: new RunStore('unused'), jobs: null, app: null });
    expect((await without.request(`/runs/${run.id}/stamp`, { method: 'POST' })).status).toBe(409);
  });
});
