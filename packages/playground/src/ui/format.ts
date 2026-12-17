import type { Exchange } from '../flow/exchange.ts';
import type { StepState } from '../flow/runner.ts';

/** JSON for the inspector: indented, with long strings (XDR, tokens) cut down so the shape stays readable. */
export function prettyJson(value: unknown, maxString = 120): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(
    value,
    (_k, v: unknown) =>
      typeof v === 'string' && v.length > maxString ? `${v.slice(0, maxString)}… (${v.length} chars)` : v,
    2,
  );
}

/** "GET /sep31/transactions/…" with long ids and query values shortened for the list. */
export function shortPath(path: string): string {
  return path
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (id) => `${id.slice(0, 8)}…`)
    .replace(/=(G[A-Z2-7]{55})/g, (_m, g: string) => `=${g.slice(0, 6)}…${g.slice(-4)}`);
}

/** The colour class for an HTTP status. */
export function statusClass(status: number): 'ok' | 'warn' | 'bad' {
  if (status < 300) return 'ok';
  if (status < 500) return 'warn';
  return 'bad';
}

export const STATE_LABEL: Record<StepState, string> = {
  idle: 'Not run',
  running: 'Running…',
  done: 'Done',
  skipped: 'Skipped',
  failed: 'Failed',
};

/** A copy-pasteable curl for an exchange, so a developer can repeat it from a terminal. */
export function toCurl(
  e: Pick<Exchange, 'method' | 'path' | 'headers' | 'requestBody'>,
  origin: string,
): string {
  const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;
  const parts = [`curl -X ${e.method} ${quote(origin + e.path)}`];
  // In double quotes, so the shell puts the token in.
  const bearer = /^bearer\b/i.test(e.headers.authorization ?? '');
  if (bearer) parts.push('-H "Authorization: Bearer $TOKEN"');
  for (const [name, value] of Object.entries(e.headers))
    if (name !== 'content-type' && !(bearer && name === 'authorization'))
      parts.push(`-H ${quote(`${name}: ${value}`)}`);
  if (e.requestBody !== null) {
    parts.push(`-H 'content-type: application/json'`);
    parts.push(`-d ${quote(JSON.stringify(e.requestBody))}`);
  }
  return parts.join(' \\\n  ');
}

/** SEP-31 statuses in the order a transfer meets them, for the timeline. */
export const STATUS_ORDER = [
  'pending_sender',
  'pending_stellar',
  'pending_receiver',
  'pending_external',
  'completed',
];
