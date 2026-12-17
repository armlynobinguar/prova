import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp, runApp, type Evidence, type RunReport } from '@prova/runner';
import { eventsOf } from '../src/model/events.ts';

let report: RunReport;
const evidence = (id: string): Evidence => report.results.find((r) => r.id === id)!.evidence;
beforeAll(async () => {
  report = await runApp(demoApp());
});

describe('eventsOf', () => {
  it('turns every piece of evidence into one line, in the order it happened', () => {
    for (const { evidence: ev } of report.results) expect(eventsOf(ev).map((e) => e.key)).toEqual(ev.order);
  });

  it('shows the token expiring: login, the minute that passes, then the 401', () => {
    const events = eventsOf(evidence('sep10.jwt-expires'));
    const login = events.findIndex((e) => e.title === 'POST /auth');
    expect(events[0]).toMatchObject({ direction: 'Prova', tone: 'scripted', ms: 0 });
    expect(events[login + 1]).toMatchObject({ direction: 'time', status: '+61 s', tone: 'scripted' });
    expect(events[login + 2]).toMatchObject({ status: '401', tone: 'bad' });
    expect(events[login + 2]!.ms).toBeGreaterThanOrEqual(61_000);
  });

  it('shows payments, callbacks and what the app said', () => {
    const events = eventsOf(evidence('sep31.duplicate-callback'));
    expect(events.find((e) => e.kind === 'payment')).toMatchObject({
      direction: 'app → Stellar',
      status: 'matched',
      title: expect.stringMatching(/^payment of \S+ USDC, memo \d+$/) as string,
    });
    const completed = events.filter((e) => e.title === 'callback: completed');
    expect(completed.map((e) => [e.direction, e.status])).toEqual([
      ['Prova → app', '200'],
      ['Prova → app', '200'],
    ]);
    expect(events.some((e) => e.title === 'acted on completed')).toBe(true);
  });

  it('goes by time for a report made before the order was kept', () => {
    const old = structuredClone(evidence('sep31.anchor-5xx'));
    delete old.order;
    const times = eventsOf(old).map((e) => e.ms);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times).toHaveLength(evidence('sep31.anchor-5xx').order!.length);
  });
});
