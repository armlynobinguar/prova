import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp, runApp, type RunReport } from '@prova/runner';
import type { StoredRun } from '@prova/runner/runs';
import { citedKeys } from '../src/model/cited.ts';
import { eventsOf } from '../src/model/events.ts';
import { foldRows } from '../src/model/fold.ts';
import { rowToShow, scenarioToShow } from '../src/ui/run-page.ts';

let report: RunReport;
let run: StoredRun;
beforeAll(async () => {
  report = await runApp(demoApp());
  run = { version: 1, id: 'r', number: 1, source: 'cli', commit: null, report };
});

function opened(id: string) {
  const result = report.results.find((r) => r.id === id)!;
  const events = eventsOf(result.evidence);
  return rowToShow(foldRows(events, citedKeys(result, events)), result)!.events[0];
}

describe('scenarioToShow', () => {
  it('opens the one in the link, else the first refusal, else the first', () => {
    expect(scenarioToShow(run, 'sep31.refund')?.id).toBe('sep31.refund');
    expect(scenarioToShow(run, null)?.id).toBe('sep10.jwt-expires');
    expect(scenarioToShow(run, 'sep99.gone')?.id).toBe('sep10.jwt-expires');
    const struck = { ...run, report: { ...report, results: report.results.slice(0, 1) } };
    expect(scenarioToShow(struck, null)?.id).toBe('sep1.toml');
  });
});

describe('rowToShow', () => {
  it('opens a refusal on the call that went wrong, not on what the app said after', () => {
    expect(opened('sep10.jwt-expires')).toMatchObject({ kind: 'call', status: '401' });
  });

  it('opens a refusal about what the app did on its last note', () => {
    expect(opened('sep31.duplicate-callback')).toMatchObject({ kind: 'note' });
  });

  it('opens a struck scenario on the first thing it rests on', () => {
    expect(opened('sep1.toml').title).toBe('GET /.well-known/stellar.toml');
  });
});
