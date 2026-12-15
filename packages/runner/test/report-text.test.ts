import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { COLOURS, refusals, resultLine, totals } from '../src/report/text.ts';
import { runApp } from '../src/suite.ts';
import type { RunReport } from '../src/types.ts';

let report: RunReport;
beforeAll(async () => {
  report = await runApp(demoApp(), { only: ['sep1.toml', 'sep10.jwt-expires'] });
});

describe('the terminal report', () => {
  it('prints one line per scenario', () => {
    expect(report.results.map((r) => resultLine(r))).toEqual([
      '✓ struck   S1   stellar.toml served',
      '✗ refused  S10  JWT expires mid-flow',
    ]);
  });

  it('explains each refusal with its evidence', () => {
    const text = refusals(report);
    expect(text).toContain('S10 · JWT expires mid-flow');
    expect(text).toContain('A good app: re-authenticates once and carries on');
    expect(text).toContain('Refused: Got 401 once its token expired and never logged in again');
    expect(text).toMatch(/PUT \/sep12\/customer → 401/);
    expect(text).not.toContain('stellar.toml served');
  });

  it('totals the run', () => {
    expect(totals(report)).toMatch(/^Prova demo remittance app: 1 struck, 1 refused of 2 scenarios in \d/);
  });

  it('only adds colour when asked', () => {
    expect(totals(report)).not.toContain('\x1b[');
    expect(totals(report, COLOURS)).toContain('\x1b[');
  });
});
