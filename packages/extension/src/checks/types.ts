import type { SepCall } from '../shared/call.ts';
import type { Sep } from '../shared/sep.ts';
import type { Known } from './known.ts';

/** One thing a spec (or good sense, "Prova") asks of a call. */
export interface Check {
  /** Stable name, so repeated calls can be folded into one line. */
  id: string;
  /** true: done right. false: your app should change. null: worth knowing, nobody's fault. */
  ok: boolean | null;
  text: string;
  ref: Sep | 'Prova';
}

/** Judges a call by what the tab had learned before it. */
export type Checker = (call: SepCall, known: Known) => Check[];

export const check = (id: string, ok: boolean | null, text: string, ref: Check['ref']): Check => ({
  id,
  ok,
  text,
  ref,
});
