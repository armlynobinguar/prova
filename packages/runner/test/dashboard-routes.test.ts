import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Jobs } from '../src/dashboard/jobs.ts';
import { dataRoutes } from '../src/dashboard/routes.ts';
import type { DashboardStatus, RunList } from '../src/dashboard/types.ts';
import { demoApp } from '../src/demo/app.ts';
import { RunStore } from '../src/runs/store.ts';

let dir: string;
let store: RunStore;
let jobs: Jobs;
let app: ReturnType<typeof dataRoutes>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prova-data-'));
  store = new RunStore(join(dir, 'runs'));
  jobs = new Jobs({ store, cwd: dir, load: async () => demoApp() });
  app = dataRoutes({ store, jobs, app: { name: 'Demo', command: 'prova run --demo' } });
});
afterEach(async () => {
  await jobs.settled();
  rmSync(dir, { recursive: true, force: true });
});

const post = (body: string, to = app) =>
  to.request('/runs', { method: 'POST', body, headers: { 'content-type': 'application/json' } });
const json = async <T>(path: string, from = app) => (await (await from.request(path)).json()) as T;

describe('dataRoutes', () => {
  it('starts a run, says how it is going, then serves it', async () => {
    expect((await post('{"only":["sep1.toml"]}')).status).toBe(202);
    expect((await json<DashboardStatus>('/status.json')).job).toMatchObject({ total: 1 });
    await jobs.settled();
    const { job } = await json<DashboardStatus>('/status.json');
    expect(job).toMatchObject({ state: 'done' });
    const { runs } = await json<RunList>('/runs.json');
    expect(runs.map((r) => r.id)).toEqual([job!.runId]);
    expect(await json(`/runs/${job!.runId}.json`)).toMatchObject({ number: 1, report: { struck: 1 } });
  });

  it('serves a run’s report as a page that can’t run scripts', async () => {
    await post('{"only":["sep1.toml"]}');
    await jobs.settled();
    const res = await app.request(`/runs/${jobs.current()!.runId}.html`);
    expect(await res.text()).toContain('SEP-31 compatibility report');
    expect(res.headers.get('content-security-policy')).toMatch(/^default-src 'none'/);
  });

  it.each(['/runs/nope.json', '/runs/..%2f..%2fpackage.json', '/runs/nope'])(
    'answers 404 to %s',
    async (path) => {
      expect((await app.request(path)).status).toBe(404);
    },
  );

  it('explains a request it can’t run', async () => {
    for (const body of ['', '{"only":"sep1.toml"}', '{"only":[]}', '{"only":["sep99.nope"]}'])
      expect((await post(body)).status).toBe(400);
    expect((await store.list()).runs).toEqual([]);
  });

  it('only shows runs when it has no app', async () => {
    const viewer = dataRoutes({ store, jobs: null, app: null });
    expect(await json('/status.json', viewer)).toEqual({
      mode: 'live',
      app: null,
      job: null,
      canStamp: false,
    });
    expect((await post('{}', viewer)).status).toBe(409);
  });
});
