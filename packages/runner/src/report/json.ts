import type { Keypair } from '@stellar/stellar-sdk';
import { withSignature } from '../sign/signature.ts';
import type { RunReport } from '../types.ts';

/**
 * The report as JSON, for CI and other tools. `version` goes up whenever a
 * field is renamed or removed, so a consumer can refuse a shape it doesn't know.
 * `evidence: false` leaves out the raw calls and steps and keeps the verdicts
 * and the lines each one cites.
 *
 * With `key`, the file carries a `signature` over exactly what it holds, with
 * or without the evidence: `prova verify` checks it.
 */
export function toJson(report: RunReport, o: { evidence?: boolean; key?: Keypair; now?: Date } = {}): string {
  const keep = o.evidence ?? true;
  const view = keep
    ? report
    : { ...report, results: report.results.map(({ evidence: _evidence, ...rest }) => rest) };
  return JSON.stringify(o.key ? withSignature(view, o.key, o.now) : view, null, 2) + '\n';
}
