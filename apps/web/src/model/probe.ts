import type { ProbeReport, RunReport, Unchecked } from '@prova/runner';

/** What the run page shows about a probe of a real anchor, beside its verdicts. */
export interface ProbeView {
  homeDomain: string;
  tomlUrl: string;
  signingKey: string | null;
  account: string;
  unchecked: Unchecked[];
  stopped: string | null;
}

/** The probe a report holds, or null for a run of an app. Read loosely: the file may be old or hand-edited. */
export function probeOf(report: RunReport): ProbeView | null {
  const probe = (report as Partial<ProbeReport>).probe;
  if (typeof probe !== 'object' || probe === null || !Array.isArray(probe.unchecked)) return null;
  return {
    homeDomain: String(probe.homeDomain ?? ''),
    tomlUrl: String(probe.tomlUrl ?? ''),
    signingKey: typeof probe.signingKey === 'string' ? probe.signingKey : null,
    account: String(probe.account ?? ''),
    unchecked: probe.unchecked,
    stopped: typeof probe.stopped === 'string' ? probe.stopped : null,
  };
}

/** How the run page names the two sides of a verdict: an app run tests the app, a probe the anchor. */
export function sides(probe: ProbeView | null): { does: string; expect: string } {
  return probe
    ? { does: 'Prova', expect: 'A compliant anchor' }
    : { does: 'The anchor', expect: 'A good app' };
}
