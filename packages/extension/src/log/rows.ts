import { shortPath } from '@prova/playground/format';
import { failed, judge, type Check, type Judged } from '@prova/checks';
import { paymentIn } from '@prova/checks/payment';
import type { SepCall } from '@prova/checks/call';
import { SEPS, type Sep } from '@prova/checks/sep';
import { titleOf } from './titles.ts';

/** One line of the log: a call, or the same poll repeated. */
export interface Row {
  id: string;
  sep: Sep;
  method: string;
  path: string;
  title: string;
  /** How many calls the line stands for. */
  count: number;
  /** "200", or "failed" when no answer came, or "sent" for a payment. */
  status: string;
  /** False when a check failed. */
  ok: boolean;
  checks: Check[];
  /** The latest of its calls, for the request and answer. */
  call: SepCall;
}

/** A SEP's mark: struck when all its calls were right, refused when one wasn't, blank when there were none. */
export interface Mark {
  code: string;
  sep: Sep;
  state: 'struck' | 'refused' | 'none';
}

export interface Log {
  rows: Row[];
  marks: Mark[];
  calls: number;
  /** Rows with a failed check. */
  problems: number;
}

function pathOf(call: SepCall): string {
  if (call.route === 'payment') {
    const p = paymentIn(call);
    return p
      ? `payment ${p.amount} → ${p.to ? `${p.to.slice(0, 4)}…${p.to.slice(-4)}` : 'anchor'}`
      : 'payment';
  }
  const url = new URL(call.url);
  return shortPath(url.pathname + url.search);
}

function statusOf(call: SepCall): string {
  if (call.status === 0) return 'failed';
  return call.route === 'payment' && call.status < 300 ? 'sent' : String(call.status);
}

const sameRow = (row: Row, { call, checks }: Judged) =>
  call.method === 'GET' &&
  row.call.method === 'GET' &&
  row.call.url === call.url &&
  row.call.status === call.status &&
  row.ok === !failed(checks);

/** Keeps the newest word on each check, so a folded line doesn't repeat itself. */
function merge(a: readonly Check[], b: readonly Check[]): Check[] {
  const newer = new Map(b.map((c) => [c.id, c]));
  const kept = a.map((c) => newer.get(c.id) ?? c);
  return [...kept, ...b.filter((c) => !a.some((x) => x.id === c.id))];
}

/** The log as the panel and popup show it: judged, polls folded, oldest first. */
export function readLog(calls: readonly SepCall[]): Log {
  const rows: Row[] = [];
  const judged = judge(calls);
  for (const item of judged) {
    const { call, checks } = item;
    const last = rows.at(-1);
    if (last && sameRow(last, item)) {
      last.count += 1;
      last.checks = merge(last.checks, checks);
      last.call = call;
      continue;
    }
    rows.push({
      id: call.id,
      sep: call.sep,
      method: call.route === 'payment' ? '—' : call.method,
      path: pathOf(call),
      title: titleOf(
        call,
        checks.some((c) => c.id === 'final'),
      ),
      count: 1,
      status: statusOf(call),
      ok: !failed(checks),
      checks,
      call,
    });
  }
  return { rows, marks: marksOf(rows), calls: judged.length, problems: rows.filter((r) => !r.ok).length };
}

/** Deposits and withdrawals get a mark only once the tab uses them: most apps send money, and never meet them. */
const ONLY_WHEN_USED: readonly Sep[] = ['SEP-24', 'SEP-6'];

function marksOf(rows: readonly Row[]): Mark[] {
  const used = SEPS.filter((sep) => !ONLY_WHEN_USED.includes(sep) || rows.some((r) => r.sep === sep));
  return used.map((sep) => {
    const own = rows.filter((r) => r.sep === sep);
    const state = own.length === 0 ? 'none' : own.every((r) => r.ok) ? 'struck' : 'refused';
    return { code: sep.replace('SEP-', 'S'), sep, state };
  });
}
