import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { summarize } from '../src/runs/types.ts';
import { runApp } from '../src/suite.ts';

describe('summarize', () => {
  it('keeps the verdicts and reasons, and leaves the evidence out', async () => {
    const report = await runApp(demoApp(), { only: ['sep1.toml', 'sep10.jwt-expires'] });
    const s = summarize({ version: 1, id: 'r1', number: 4, source: 'cli', commit: null, report });
    expect(s).toMatchObject({ id: 'r1', number: 4, source: 'cli', struck: 1, refused: 1, app: report.app });
    expect(s.outcomes.map((o) => [o.id, o.verdict])).toEqual([
      ['sep1.toml', 'struck'],
      ['sep10.jwt-expires', 'refused'],
    ]);
    expect(JSON.stringify(s)).not.toContain('evidence');
  });
});
