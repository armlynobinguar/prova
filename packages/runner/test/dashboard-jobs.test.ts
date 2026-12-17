import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Jobs } from '../src/dashboard/jobs.ts';
import { demoApp } from '../src/demo/app.ts';
import { RunStore } from '../src/runs/store.ts';

let dir: string;
let store: RunStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prova-jobs-'));
  store = new RunStore(join(dir, 'runs'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('Jobs', () => {
  it('runs the scenarios asked for and keeps the run', async () => {
    const jobs = new Jobs({ store, cwd: dir, load: async () => demoApp() });
    expect(jobs.current()).toBeNull();
    const job = jobs.start(['sep1.toml', 'sep10.jwt-expires']);
    expect(job).toMatchObject({ state: 'running', total: 2 });
    await jobs.settled();
    expect(jobs.current()).toMatchObject({ state: 'done', error: null });
    expect(job.finished.map((f) => f.verdict)).toEqual(['struck', 'refused']);
    expect(await store.get(job.runId!)).toMatchObject({ number: 1, source: 'dashboard' });
  });

  it('loads the app again for each run, so an edit counts', async () => {
    let loads = 0;
    const load = async () => demoApp({ reauthenticate: ++loads > 1 });
    const jobs = new Jobs({ store, cwd: dir, load });
    jobs.start(['sep10.jwt-expires']);
    await jobs.settled();
    jobs.start(['sep10.jwt-expires']);
    await jobs.settled();
    expect((await store.list()).runs.map((r) => r.refused)).toEqual([0, 1]);
  });

  it('runs one at a time, and only scenarios that exist', async () => {
    const jobs = new Jobs({ store, cwd: dir, load: async () => demoApp() });
    expect(() => jobs.start(['sep99.nope'])).toThrow(/No scenario called sep99.nope/);
    expect(() => jobs.start([])).toThrow(/at least one/);
    jobs.start(['sep1.toml']);
    expect(() => jobs.start()).toThrow(/already going/);
    await jobs.settled();
  });

  it('says why when the app can’t be loaded, and can run again', async () => {
    let broken = true;
    const load = async () => {
      if (broken) throw new Error('Unexpected token');
      return demoApp();
    };
    const jobs = new Jobs({ store, cwd: dir, load });
    jobs.start(['sep1.toml']);
    await jobs.settled();
    expect(jobs.current()).toMatchObject({ state: 'failed', error: 'Unexpected token', runId: null });
    broken = false;
    jobs.start(['sep1.toml']);
    await jobs.settled();
    expect(jobs.current()?.state).toBe('done');
  });
});
