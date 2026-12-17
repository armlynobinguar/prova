import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp, runApp, type RunReport } from '@prova/runner';
import { citedKeys } from '../src/model/cited.ts';
import { eventsOf, type RunEvent } from '../src/model/events.ts';
import { foldRows } from '../src/model/fold.ts';
import { inspect } from '../src/model/inspect.ts';

let report: RunReport;
beforeAll(async () => {
  report = await runApp(demoApp());
});

function inspected(id: string, pick: (e: RunEvent) => boolean) {
  const result = report.results.find((r) => r.id === id)!;
  const events = eventsOf(result.evidence);
  const row = foldRows(events, citedKeys(result, events)).find((r) => pick(r.events[0]))!;
  return inspect(row, result);
}

describe('inspect', () => {
  it('shows what was sent, what came back, and why it mattered', () => {
    const i = inspected('sep10.jwt-expires', (e) => e.status === '401');
    expect(i.blocks.at(-1)).toMatchObject({ label: 'Response · 401' });
    expect(i.blocks.at(-1)!.text).toContain('error');
    expect(i.part).toMatchObject({
      tone: 'refused',
      text: 'Got 401 once its token expired and never logged in again',
    });
    expect(i.spec?.href).toMatch(/\/sep-00\d\d\.md$/);
  });

  it('never shows a login token', () => {
    const i = inspected('sep10.challenge', (e) => e.title === 'POST /auth');
    expect(i.blocks.at(-1)!.text).toContain('[token left out]');
  });

  it('says what Prova did on purpose', () => {
    const i = inspected('sep10.jwt-expires', (e) => e.kind === 'step');
    expect(i.part.tone).toBe('scripted');
    expect(i.blocks.map((b) => b.label)).toEqual(['Fired', 'Changed']);
    expect(i.spec).toBeNull();
  });

  it('doesn’t blame a call the verdict doesn’t cite', () => {
    const i = inspected('sep31.duplicate-callback', (e) => e.title.includes('stellar.toml'));
    expect(i.part).toMatchObject({ tone: 'plain', label: 'Not in the verdict' });
  });

  it('says so when an older report didn’t keep the answer', () => {
    const result = structuredClone(report.results[0]!);
    for (const c of result.evidence.calls) delete c.responseBody;
    const [event] = eventsOf(result.evidence).filter((e) => e.kind === 'call');
    const i = inspect({ key: event!.key, events: [event!], cited: false }, result);
    expect(i.blocks.at(-1)!.text).toBe('(not kept in this report)');
  });
});
