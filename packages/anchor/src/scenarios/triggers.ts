import type { Sep31Status } from '../sep31/transaction.ts';
import type { Trigger } from './types.ts';

/** Something that happened in the anchor, for triggers to match. */
export type Happening =
  | { kind: 'start' }
  | { kind: 'request'; method: string; path: string }
  | { kind: 'status'; status: Sep31Status }
  | { kind: 'tick'; elapsedMs: number };

const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** A trigger in words, for the log: "on start", "on the 2nd POST /sep31/transactions". */
export function describeTrigger(t: Trigger): string {
  switch (t.on) {
    case 'start':
      return 'on start';
    case 'request':
      return `on the ${ordinal(t.nth ?? 1)} ${t.method ? `${t.method.toUpperCase()} ` : ''}${t.path}`;
    case 'status':
      return `when a transaction is ${t.status}`;
    case 'after':
      return `${t.seconds} s after start`;
  }
}

/** Whether a request path is under the trigger's path, a whole segment at a time. */
export function underPath(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);
}

/**
 * Whether `h` fires `t`. Request triggers count matching requests in `seen`, so
 * `nth: 2` fires on the second one; the caller keeps one counter per step.
 */
export function fires(t: Trigger, h: Happening, seen: { count: number }): boolean {
  switch (t.on) {
    case 'start':
      return h.kind === 'start';
    case 'status':
      return h.kind === 'status' && h.status === t.status;
    case 'after':
      return h.kind === 'tick' && h.elapsedMs >= t.seconds * 1000;
    case 'request': {
      if (h.kind !== 'request' || !underPath(h.path, t.path)) return false;
      if (t.method && t.method.toUpperCase() !== h.method.toUpperCase()) return false;
      seen.count += 1;
      return seen.count === (t.nth ?? 1);
    }
  }
}
