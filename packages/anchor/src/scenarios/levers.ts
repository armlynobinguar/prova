import type { Action, LeverName, Levers } from './types.ts';

const NAMES: LeverName[] = ['auth', 'kyc', 'market', 'sep31', 'faults', 'transfers'];

/** A deep copy of every lever, to put back when the scenario ends. */
export function snapshot(levers: Levers): Levers {
  return structuredClone(levers);
}

/**
 * Puts the saved values back into the live objects. The objects themselves stay
 * the same, since the routes hold them by reference.
 */
export function restore(levers: Levers, saved: Levers): void {
  for (const name of NAMES) {
    const live = levers[name] as unknown as Record<string, unknown>;
    const old = structuredClone(saved[name]) as unknown as Record<string, unknown>;
    for (const key of Object.keys(live)) if (!(key in old)) delete live[key];
    Object.assign(live, old);
  }
}

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/** Applies one action to the live levers and says what changed, for the log. */
export function apply(levers: Levers, action: Action, now: number): string[] {
  if ('outage' in action) {
    const { seconds, paths = [], status = 503 } = action.outage;
    levers.faults.outage = { paths, status, until: now + seconds * 1000 };
    const where = paths.length ? paths.join(', ') : 'every SEP route';
    return [`outage: ${status} on ${where} for ${seconds} s`];
  }
  const live = levers[action.set] as unknown as Record<string, unknown>;
  return Object.entries(action.to).map(([key, value]) => {
    live[key] = structuredClone(value);
    return `${action.set}.${key} = ${show(value)}`;
  });
}
