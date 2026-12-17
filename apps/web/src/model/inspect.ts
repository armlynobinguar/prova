import type { ScenarioResult } from '@prova/runner';
import { duration, offset, pretty } from '../ui/format.ts';
import type { RunEvent } from './events.ts';
import type { Row } from './fold.ts';

export interface Inspection {
  title: string;
  /** "app → Prova · +61.0 s". */
  when: string;
  blocks: { label: string; text: string }[];
  /** What the event has to do with the verdict. */
  part: { tone: 'struck' | 'refused' | 'scripted' | 'plain'; label: string; text: string };
  spec: { label: string; href: string } | null;
}

const block = (label: string, text: string | null) => ({ label, text: text ? pretty(text) : '(empty)' });

function blocksOf(e: RunEvent): Inspection['blocks'] {
  switch (e.kind) {
    case 'call': {
      const { requestBody, responseBody, status } = e.record;
      return [
        ...(requestBody !== null ? [block('Request', requestBody)] : []),
        // Reports made before answers were kept don't have one.
        responseBody === undefined
          ? { label: `Response · ${status}`, text: '(not kept in this report)' }
          : block(`Response · ${status}`, responseBody),
      ];
    }
    case 'callback':
      return [
        { label: 'To', text: e.record.url },
        block('Request', e.record.body),
        { label: 'Your app answered', text: String(e.record.responseStatus ?? e.record.error ?? 'nothing') },
      ];
    case 'payment':
      return [
        block('Payment', JSON.stringify(e.record.payment)),
        { label: `Prova said: ${e.record.outcome}`, text: e.record.reason },
      ];
    case 'step':
      return [
        { label: 'Fired', text: e.record.trigger },
        { label: 'Changed', text: e.record.did.join('\n') || 'Nothing' },
      ];
    case 'warp':
      return [{ label: 'Time passed', text: `${e.record.seconds} s, at once` }];
    case 'note':
      return [{ label: `ctx.note('${e.record.kind}')`, text: e.record.detail }];
  }
}

function partOf(row: Row, result: ScenarioResult): Inspection['part'] {
  const [e] = row.events;
  if (e.kind === 'step')
    return { tone: 'scripted', label: 'Scripted', text: 'Prova did this on purpose: it is the scenario.' };
  if (e.kind === 'warp')
    return { tone: 'scripted', label: 'Scripted', text: 'Prova let this time pass, as a real user would.' };
  if (row.cited) return { tone: result.verdict, label: `Why it was ${result.verdict}`, text: result.reason };
  return { tone: 'plain', label: 'Not in the verdict', text: 'The verdict doesn’t rest on this.' };
}

function specOf(e: RunEvent): Inspection['spec'] {
  const sep = e.kind === 'call' ? e.record.sep : e.kind === 'callback' ? e.record.sep : null;
  const number = sep && /^SEP-(\d+)$/.exec(sep)?.[1];
  if (!number) return null;
  return {
    label: `${sep} specification`,
    href: `https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-${number.padStart(4, '0')}.md`,
  };
}

/** Everything the inspector shows for one row of the timeline. */
export function inspect(row: Row, result: ScenarioResult): Inspection {
  const [first] = row.events;
  const last = row.events.at(-1)!;
  const times = row.events.length;
  const when =
    times === 1
      ? offset(first.ms)
      : `${offset(first.ms)} to ${offset(last.ms)} · ${times} times in ${duration(last.ms - first.ms)}`;
  return {
    title: first.title,
    when: `${first.direction} · ${when}`,
    blocks: blocksOf(last),
    part: partOf(row, result),
    spec: specOf(first),
  };
}
