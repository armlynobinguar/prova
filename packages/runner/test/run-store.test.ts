import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { newRunId, RunStore } from '../src/runs/store.ts';
import type { RunOrigin } from '../src/runs/types.ts';
import { runApp } from '../src/suite.ts';
import type { RunReport } from '../src/types.ts';

const origin: RunOrigin = { source: 'cli', commit: null };
let report: RunReport;
let root: string;
let dir: string;
beforeAll(async () => {
  report = await runApp(demoApp(), { only: ['sep1.toml'] });
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'prova-runs-'));
  dir = join(root, '.prova', 'runs');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const at = (startedAt: string): RunReport => ({ ...report, startedAt });

describe('RunStore', () => {
  it('saves runs, numbers them and lists them newest first', async () => {
    const store = new RunStore(dir);
    const one = await store.save(at('2026-12-17T06:00:00.000Z'), origin);
    const two = await store.save(at('2026-12-17T06:05:00.000Z'), { ...origin, source: 'ci' });
    expect([one.number, two.number]).toEqual([1, 2]);
    const { runs, unreadable } = await new RunStore(dir).list();
    expect(runs.map((r) => [r.number, r.source])).toEqual([
      [2, 'ci'],
      [1, 'cli'],
    ]);
    expect(unreadable).toBe(0);
  });

  it('gives a run back whole, evidence included', async () => {
    const store = new RunStore(dir);
    const { id } = await store.save(report, origin);
    expect((await store.get(id))?.report).toEqual(JSON.parse(JSON.stringify(report)));
  });

  it('is empty before the first run, without making the folder', async () => {
    expect(await new RunStore(dir).list()).toEqual({ runs: [], unreadable: 0 });
    expect(existsSync(dir)).toBe(false);
  });

  it('only opens runs, whatever the id says', async () => {
    const store = new RunStore(dir);
    await store.save(report, origin);
    writeFileSync(join(root, 'secret.json'), '{}');
    for (const id of ['../../secret', '..\\..\\secret', '', 'nope', newRunId(report.startedAt)])
      expect(await store.get(id)).toBeNull();
  });

  it('counts files it can’t read instead of failing, and ignores other files', async () => {
    const store = new RunStore(dir);
    await store.save(report, origin);
    writeFileSync(join(dir, `${newRunId('2026-12-17T07:00:00.000Z')}.json`), '{ half a fi');
    writeFileSync(join(dir, `${newRunId('2026-12-17T08:00:00.000Z')}.json`), '{"version":2}');
    writeFileSync(join(dir, 'package.json'), '{}');
    const { runs, unreadable } = await store.list();
    expect(runs).toHaveLength(1);
    expect(unreadable).toBe(2);
  });

  it('keeps a folder it made out of git, and leaves yours alone', async () => {
    await new RunStore(dir).save(report, origin);
    expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toBe('*\n');
    const yours = join(root, 'kept');
    mkdirSync(yours);
    await new RunStore(yours).save(report, origin);
    expect(existsSync(join(yours, '.gitignore'))).toBe(false);
  });
});
