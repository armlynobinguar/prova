import type { Evidence } from '@prova/runner';
import { startOf } from '@prova/runner/cite';

type Call = Evidence['calls'][number];
type Callback = Evidence['callbacks'][number];
type Payment = Evidence['payments'][number];
type Step = Evidence['steps'][number];
type Warp = Evidence['warps'][number];
type Note = Evidence['notes'][number];

export type Source =
  | { kind: 'call'; record: Call }
  | { kind: 'callback'; record: Callback }
  | { kind: 'payment'; record: Payment }
  | { kind: 'step'; record: Step }
  | { kind: 'warp'; record: Warp }
  | { kind: 'note'; record: Note };

/** One line of a run's timeline. */
export type RunEvent = Source & {
  /** The evidence entry it came from, e.g. `call:<id>`. Unique within a run. */
  key: string;
  /** Milliseconds since the run's first thing happened, on the run's own clock. */
  ms: number;
  /** Who did it, to whom: "app → Prova". */
  direction: string;
  title: string;
  status: string;
  /** How the status reads: an answer that went well, one that didn't, something Prova did on purpose, or neither. */
  tone: 'ok' | 'bad' | 'scripted' | 'plain';
};

type Keyed = Source & { key: string };

/** Every piece of evidence with its key. Keys match the runner's `order` entries. */
function pieces(ev: Evidence): Keyed[] {
  // Listed causes first, which is the order ties fall back to in reports without `order`.
  return [
    ...ev.steps.map((record, i): Keyed => ({ kind: 'step', key: `step:${i}`, record })),
    ...ev.calls.map((record): Keyed => ({ kind: 'call', key: `call:${record.id}`, record })),
    ...ev.warps.map((record, i): Keyed => ({ kind: 'warp', key: `warp:${i}`, record })),
    ...ev.payments.map((record): Keyed => ({ kind: 'payment', key: `payment:${record.payment.id}`, record })),
    ...ev.callbacks.map((record): Keyed => ({ kind: 'callback', key: `callback:${record.id}`, record })),
    ...ev.notes.map((record, i): Keyed => ({ kind: 'note', key: `note:${i}`, record })),
  ];
}

const timeOf = (s: Source) => (s.kind === 'payment' ? s.record.payment.at : s.record.at);

function inOrder(ev: Evidence): Keyed[] {
  const all = pieces(ev);
  const place = new Map((ev.order ?? []).map((entry, i) => [entry as string, i]));
  // A report made before the order was kept only has times to go by, and so does one that lost entries.
  if (!all.every((p) => place.has(p.key))) return all.sort((a, b) => timeOf(a) - timeOf(b));
  return all.sort((a, b) => place.get(a.key)! - place.get(b.key)!);
}

const NOTES: Record<string, { direction: string; title: (detail: string) => string; status: string }> = {
  'told-user': { direction: 'app → user', title: (d) => `“${d}”`, status: 'shown' },
  status: { direction: 'app', title: (d) => `acted on ${d}`, status: 'noted' },
  'gave-up': { direction: 'app', title: (d) => `gave up: ${d}`, status: 'noted' },
};

function describe(s: Source): Pick<RunEvent, 'direction' | 'title' | 'status' | 'tone'> {
  switch (s.kind) {
    case 'call': {
      const { method, path, query, status } = s.record;
      return {
        direction: 'app → Prova',
        title: `${method} ${path}${query}`,
        status: String(status),
        tone: status < 400 ? 'ok' : 'bad',
      };
    }
    case 'callback': {
      const { event, responseStatus } = s.record;
      const ok = responseStatus !== null && responseStatus < 400;
      return {
        direction: 'Prova → app',
        title: `callback: ${event}`,
        status: responseStatus === null ? 'no answer' : String(responseStatus),
        tone: ok ? 'ok' : 'bad',
      };
    }
    case 'payment': {
      const { payment, outcome } = s.record;
      const asset =
        payment.asset === 'stellar:native' ? 'XLM' : (payment.asset.split(':')[1] ?? payment.asset);
      return {
        direction: 'app → Stellar',
        title: `payment of ${payment.amount} ${asset}, memo ${payment.memo ?? '(none)'}`,
        status: outcome,
        tone: outcome === 'matched' ? 'ok' : 'bad',
      };
    }
    case 'step':
      return { direction: 'Prova', title: s.record.step, status: 'scripted', tone: 'scripted' };
    case 'warp':
      return { direction: 'time', title: s.record.why, status: `+${s.record.seconds} s`, tone: 'scripted' };
    case 'note': {
      const known = Object.hasOwn(NOTES, s.record.kind) ? NOTES[s.record.kind] : undefined;
      if (!known)
        return {
          direction: 'app',
          title: `${s.record.kind}: ${s.record.detail}`,
          status: 'noted',
          tone: 'plain',
        };
      return {
        direction: known.direction,
        title: known.title(s.record.detail),
        status: known.status,
        tone: 'plain',
      };
    }
  }
}

/** Everything that happened in a run, in order, as lines to show. */
export function eventsOf(ev: Evidence): RunEvent[] {
  const start = startOf(ev);
  return inOrder(ev).map((piece) => ({
    ...piece,
    ms: Math.max(0, timeOf(piece) - start),
    ...describe(piece),
  }));
}
