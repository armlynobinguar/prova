import type { CallRecord } from '@prova/anchor';
import type { CheckResult, Evidence, Note } from '../types.ts';

export interface CallQuery {
  method?: string;
  /** Exact path, or a prefix when it ends with `*`. */
  path?: string;
  /** Exact status, or a class like `2xx` / `4xx`. */
  status?: number | `${1 | 2 | 3 | 4 | 5}xx`;
  /** Only calls made at or after this time (ms). */
  from?: number;
  /** Only calls made before this time (ms). */
  before?: number;
}

function pathMatches(path: string, want: string): boolean {
  return want.endsWith('*') ? path.startsWith(want.slice(0, -1)) : path === want;
}

function statusMatches(status: number, want: CallQuery['status']): boolean {
  if (want === undefined) return true;
  if (typeof want === 'number') return status === want;
  return Math.floor(status / 100) === Number(want[0]);
}

/** The calls that match, oldest first. */
export function calls(ev: Evidence, q: CallQuery = {}): CallRecord[] {
  return ev.calls.filter(
    (c) =>
      (q.method === undefined || c.method === q.method) &&
      (q.path === undefined || pathMatches(c.path, q.path)) &&
      statusMatches(c.status, q.status) &&
      (q.from === undefined || c.at >= q.from) &&
      (q.before === undefined || c.at < q.before),
  );
}

/** The first matching call, or undefined. */
export const first = (ev: Evidence, q: CallQuery = {}) => calls(ev, q)[0];

/** When the run's first thing happened: the zero for the `+1.2 s` times in citations. */
export function startOf(ev: Evidence): number {
  const times = [...ev.calls.map((c) => c.at), ...ev.steps.map((s) => s.at), ...ev.notes.map((n) => n.at)];
  return times.length ? Math.min(...times) : 0;
}

const seconds = (ms: number) => `+${(ms / 1000).toFixed(1)} s`;

/** One call as a line of evidence: "POST /auth → 200 (+0.4 s)". */
export function citeCall(ev: Evidence, c: CallRecord): string {
  return `${c.method} ${c.path}${c.query} → ${c.status} (${seconds(c.at - startOf(ev))})`;
}

/** One note as a line of evidence. */
export function citeNote(ev: Evidence, n: Note): string {
  return `App noted ${n.kind}: “${n.detail}” (${seconds(n.at - startOf(ev))})`;
}

/** The notes of a kind, optionally whose detail matches. */
export function notes(ev: Evidence, kind: Note['kind'], detail?: RegExp): Note[] {
  return ev.notes.filter((n) => n.kind === kind && (!detail || detail.test(n.detail)));
}

/** Facts every verdict carries when they apply: what the app threw, whether it ran out of time. */
function context(ev: Evidence): string[] {
  const lines: string[] = [];
  if (ev.error) lines.push(`The app threw: ${ev.error}`);
  if (ev.timedOut) lines.push('The app was still running at the time limit and was stopped');
  for (const w of ev.warps)
    lines.push(`Prova paused ${w.seconds} s (${seconds(w.at - startOf(ev))}): ${w.why}`);
  for (const s of ev.steps)
    lines.push(`Step “${s.step}” fired ${s.trigger}: ${s.did.join(', ') || 'no change'}`);
  return lines;
}

export const struck = (ev: Evidence, reason: string, cited: string[] = []): CheckResult => ({
  verdict: 'struck',
  reason,
  cited: [...cited, ...context(ev)],
});

export const refused = (ev: Evidence, reason: string, cited: string[] = []): CheckResult => ({
  verdict: 'refused',
  reason,
  cited: [...cited, ...context(ev)],
});

/** The last few calls, for a refusal that has nothing more specific to point at. */
export const lastCalls = (ev: Evidence, n = 3) => ev.calls.slice(-n).map((c) => citeCall(ev, c));
