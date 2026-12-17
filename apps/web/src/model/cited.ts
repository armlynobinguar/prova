import type { ScenarioResult } from '@prova/runner';
import { citeCall, citeNote } from '@prova/runner/cite';
import type { RunEvent } from './events.ts';

/**
 * The events a verdict rests on, by key. A verdict cites evidence as lines of
 * text, so each event is put the way the runner would cite it and matched.
 * Two polls in the same tenth of a second read the same: each line then
 * claims one event, the earliest left, so no more are marked than were cited.
 */
export function citedKeys(result: ScenarioResult, events: readonly RunEvent[]): Set<string> {
  const { evidence, cited } = result;
  const keys = new Set<string>();
  for (const line of cited) {
    const event = events.find((e) => !keys.has(e.key) && cites(line, e));
    if (event) keys.add(event.key);
  }
  return keys;

  function cites(line: string, e: RunEvent): boolean {
    if (e.kind === 'call') return line === citeCall(evidence, e.record);
    if (e.kind === 'note') return line === citeNote(evidence, e.record);
    if (e.kind === 'payment') {
      const { amount, memo } = e.record.payment;
      return line.startsWith(`Payment of ${amount} with `) && line.includes(`memo ${memo ?? '(none)'}:`);
    }
    return false;
  }
}
