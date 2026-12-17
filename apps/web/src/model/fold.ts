import type { RunEvent } from './events.ts';

/** One row of the timeline: an event, or the same poll made several times in a row. */
export interface Row {
  /** The first event's key. */
  key: string;
  events: [RunEvent, ...RunEvent[]];
  cited: boolean;
}

/**
 * Folds repeated polls into one row, so 38 of them don't bury what came
 * after. Only reads that got the same status fold, and what a verdict cites
 * stays apart from what it doesn't.
 */
export function foldRows(events: readonly RunEvent[], cited: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  for (const event of events) {
    const last = rows.at(-1);
    const isCited = cited.has(event.key);
    if (last && last.cited === isCited && repeats(last.events[0], event)) last.events.push(event);
    else rows.push({ key: event.key, events: [event], cited: isCited });
  }
  return rows;
}

function repeats(a: RunEvent, b: RunEvent): boolean {
  return (
    a.kind === 'call' &&
    b.kind === 'call' &&
    a.record.method === 'GET' &&
    a.title === b.title &&
    a.status === b.status
  );
}
