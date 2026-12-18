import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeSample } from '../src/dashboard/sample.ts';
import type { DashboardStatus, RunList } from '../src/dashboard/types.ts';
import type { StoredRun } from '../src/runs/types.ts';

let dir: string;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'prova-sample-'));
  await writeSample(dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const read = <T>(path: string) => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;

describe('writeSample', () => {
  it('tells of a refusal being fixed, newest first', () => {
    const { runs } = read<RunList>('runs.json');
    expect(runs.map((r) => [r.number, r.struck, r.refused])).toEqual([
      [3, 13, 1],
      [2, 1, 0],
      [1, 12, 2],
    ]);
    expect(new Set(runs.map((r) => r.app)).size).toBe(1);
  });

  it('writes each run whole, with its report, and says it is a sample', () => {
    for (const { id } of read<RunList>('runs.json').runs) {
      expect(read<StoredRun>(`runs/${id}.json`).report.results[0]!.evidence.calls.length).toBeGreaterThan(0);
      expect(readFileSync(join(dir, 'runs', `${id}.html`), 'utf8')).toContain('compatibility report');
    }
    expect(read<DashboardStatus>('status.json')).toEqual({ mode: 'sample', app: null, job: null });
  });

  it('signs each run with one key, as a real dashboard would', () => {
    const { runs } = read<RunList>('runs.json');
    const signers = new Set(runs.map((r) => r.seal?.state === 'signed' && r.seal.signer));
    expect(signers.size).toBe(1);
    expect([...signers][0]).toMatch(/^G/);
  });
});
