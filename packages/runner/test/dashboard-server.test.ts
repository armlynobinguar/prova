import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDashboard, type RunningDashboard } from '../src/dashboard/server.ts';
import { RunStore } from '../src/runs/store.ts';

let dir: string;
let running: RunningDashboard;
const options = () => ({ store: new RunStore(join(dir, 'runs')), jobs: null, app: null });
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'prova-server-'));
  running = await startDashboard({ ...options(), port: 0 });
});
afterAll(async () => {
  await running.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('startDashboard', () => {
  it('answers on localhost, guarded', async () => {
    const url = running.url.replace('localhost', '127.0.0.1');
    expect(await (await fetch(`${url}/data/runs.json`)).json()).toEqual({ runs: [], unreadable: 0 });
    const other = await fetch(`${url}/data/runs.json`, { headers: { origin: 'https://evil.example' } });
    expect(other.status).toBe(403);
  });

  it('rejects when the port is taken', async () => {
    const port = Number(new URL(running.url).port);
    await expect(startDashboard({ ...options(), port })).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });
});
