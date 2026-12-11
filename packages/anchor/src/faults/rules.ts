/**
 * Failures that belong to no SEP: the anchor going down for a while, or
 * answering slowly. Read on every request, like the other rules, so a scenario
 * can start an outage in the middle of a run.
 */
export interface Outage {
  /** Paths it covers, as prefixes: `/sep31` covers every SEP-31 route. Empty covers every SEP route. */
  paths: string[];
  /** The status every covered request gets, 500 to 599. */
  status: number;
  /** Milliseconds since epoch when the anchor answers again. */
  until: number;
}

export interface FaultRules {
  outage: Outage | null;
  /** Milliseconds added before every SEP response. */
  latencyMs: number;
}

export function defaultFaultRules(overrides: Partial<FaultRules> = {}): FaultRules {
  return { outage: null, latencyMs: 0, ...overrides };
}

/** Prova's own API and the playground never fail: they're how you watch the failure. */
const NEVER_FAILS = ['/_prova', '/playground', '/health'];

/** Whether a request to `path` at `at` falls inside the outage. */
export function inOutage(outage: Outage | null, path: string, at: number): boolean {
  if (!outage || at >= outage.until) return false;
  if (NEVER_FAILS.some((p) => path === p || path.startsWith(`${p}/`))) return false;
  return outage.paths.length === 0 || outage.paths.some((p) => path === p || path.startsWith(`${p}/`));
}
