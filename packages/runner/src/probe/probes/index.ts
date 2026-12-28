import type { Probe } from '../types.ts';
import { CALLBACK_PROBES } from './callbacks.ts';
import { SEP1_PROBES } from './sep1.ts';
import { SEP10_PROBES } from './sep10.ts';
import { SEP12_PROBES } from './sep12.ts';
import { SEP31_INFO, SEP31_PROBES } from './sep31.ts';
import { QUOTE_EXPIRY_PROBES, SEP38_PROBES } from './sep38.ts';

/**
 * Every probe, in the order they run. SEP-31's GET /info comes before SEP-12
 * and SEP-38, which need to know the customer types and the asset; honouring
 * a quote comes after a transaction could be opened at all.
 */
export const PROBES: readonly Probe[] = [
  ...SEP1_PROBES,
  ...SEP10_PROBES,
  SEP31_INFO,
  ...SEP12_PROBES,
  ...SEP38_PROBES,
  ...SEP31_PROBES,
  ...QUOTE_EXPIRY_PROBES,
  ...CALLBACK_PROBES,
];

/** The probes' ids, for --only and the docs. */
export const probeIds = () => PROBES.map((p) => p.id);
