import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp, runApp, type RunReport } from '@prova/runner';
import { citedKeys } from '../src/model/cited.ts';
import { eventsOf } from '../src/model/events.ts';

let report: RunReport;
beforeAll(async () => {
  report = await runApp(demoApp());
});

function citedIn(id: string) {
  const result = report.results.find((r) => r.id === id)!;
  const events = eventsOf(result.evidence);
  const keys = citedKeys(result, events);
  return { result, events: events.filter((e) => keys.has(e.key)) };
}

describe('citedKeys', () => {
  it('finds the 401 behind the expired token’s refusal', () => {
    const { events } = citedIn('sep10.jwt-expires');
    expect(events.some((e) => e.kind === 'call' && e.status === '401')).toBe(true);
  });

  it('finds every status the app acted on twice', () => {
    const { result, events } = citedIn('sep31.duplicate-callback');
    const acted = result.evidence.notes.filter((n) => n.kind === 'status');
    expect(events.map((e) => e.kind)).toEqual(acted.map(() => 'note'));
  });

  it('finds the payment the memo check looked at', () => {
    expect(citedIn('sep31.memo-mismatch').events.map((e) => e.kind)).toEqual(['call', 'payment']);
  });

  it('finds an event for every call, note and payment any verdict cites', () => {
    for (const { id } of report.results) {
      const { result, events } = citedIn(id);
      const lines = result.cited.filter((l) => /^([A-Z]+ \/|App noted|Payment of)/.test(l));
      expect([id, events.length]).toEqual([id, lines.length]);
    }
  });
});
