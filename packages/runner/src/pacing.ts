import type { VirtualClock } from './clock.ts';

/** A pause Prova adds to a run, the way a real user would pause between two screens. */
export interface Warp {
  /** After the first successful response to this call. */
  after: { method: string; path: string };
  seconds: number;
  /** Why the pause is there, for the report. */
  why: string;
}

/** A pause that happened, for the evidence. */
export interface WarpRecord {
  at: number;
  seconds: number;
  why: string;
}

/**
 * Scenarios whose failure only shows when time passes between two steps: a
 * token that lasts 60 s can't expire in a flow that takes 20 ms. Prova lets that
 * time pass at the moment a user would plausibly pause.
 */
export const WARPS: Readonly<Record<string, readonly Warp[]>> = {
  'sep10.jwt-expires': [
    {
      after: { method: 'POST', path: '/auth' },
      seconds: 61,
      why: 'The user waits a minute after logging in',
    },
  ],
  'sep38.quote-expires': [
    { after: { method: 'POST', path: '/sep38/quote' }, seconds: 6, why: 'The user reads the quote for 6 s' },
  ],
  'sep24.popup-abandoned': [
    {
      after: { method: 'GET', path: '/sep24/interactive' },
      seconds: 61,
      why: 'The user leaves the popup open and walks away for a minute',
    },
  ],
  'sep24.url-expires': [
    {
      after: { method: 'POST', path: '/sep24/transactions/deposit/interactive' },
      seconds: 10,
      why: 'The user takes 10 s to open the popup',
    },
  ],
};

/** Watches responses and lets each warp's time pass once, after its call first succeeds. */
export function pacer(clock: VirtualClock, warps: readonly Warp[] = []) {
  const done = new Set<number>();
  const records: WarpRecord[] = [];
  return {
    records,
    after(req: Request, res: Response): void {
      if (!res.ok) return;
      const path = new URL(req.url).pathname;
      warps.forEach((w, i) => {
        if (done.has(i) || w.after.method !== req.method || w.after.path !== path) return;
        done.add(i);
        records.push({ at: clock.now(), seconds: w.seconds, why: w.why });
        clock.advance(w.seconds * 1000);
      });
    },
  };
}
