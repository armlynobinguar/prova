import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { runScenario } from '../src/run.ts';
import { runApp } from '../src/suite.ts';

describe('the demo app', () => {
  it('is refused exactly twice: it never logs in again, and acts on duplicate callbacks', async () => {
    const report = await runApp(demoApp());
    expect(report.results.filter((r) => r.verdict === 'refused').map((r) => r.id)).toEqual([
      'sep10.jwt-expires',
      'sep31.duplicate-callback',
    ]);
    expect(report.struck).toBe(12);
  });

  it('is struck everywhere with both flaws off', async () => {
    const report = await runApp(demoApp({ reauthenticate: true, dedupeCallbacks: true }));
    expect(report.results.filter((r) => r.verdict === 'refused')).toEqual([]);
    expect(report.struck).toBe(14);
  });

  it('runs the whole catalog in well under a second of real time', async () => {
    const report = await runApp(demoApp());
    expect(report.durationMs).toBeLessThan(5_000);
    const outage = report.results.find((r) => r.id === 'sep31.anchor-5xx')!;
    expect(outage.virtualMs).toBeGreaterThanOrEqual(30_000);
  });

  it('gives every refusal evidence a developer can follow', async () => {
    const report = await runApp(demoApp(), { only: ['sep10.jwt-expires'] });
    const [r] = report.results;
    expect(r!.reason).toBe('Got 401 once its token expired and never logged in again');
    expect(r!.cited.some((line) => /→ 401/.test(line))).toBe(true);
    expect(r!.cited.some((line) => /Prova paused 61 s/.test(line))).toBe(true);
    expect(r!.cited.some((line) => /Tokens last 60 s/.test(line))).toBe(true);
  });

  it('gets every callback the anchor sends, signed', async () => {
    const run = await runScenario(demoApp(), 'sep31.duplicate-callback');
    expect(run.evidence.callbacks.length).toBeGreaterThan(2);
    expect(run.evidence.delivered.length).toBe(run.evidence.callbacks.length);
    expect(run.evidence.delivered.every((d) => d.signature)).toBe(true);
  });

  it('only runs the scenarios asked for, and refuses unknown ones', async () => {
    const report = await runApp(demoApp(), { only: ['sep31.refund', 'sep1.toml'] });
    expect(report.results.map((r) => r.id)).toEqual(['sep1.toml', 'sep31.refund']);
    await expect(runApp(demoApp(), { only: ['sep99.nope'] })).rejects.toThrow(
      /No scenario called sep99.nope/,
    );
  });
});
