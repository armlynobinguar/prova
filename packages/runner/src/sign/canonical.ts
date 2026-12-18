import { createHash } from 'node:crypto';

/**
 * One way to write a JSON value, so the same report always gives the same
 * bytes: keys sorted at every depth, no spaces, and what JSON can't hold
 * (undefined, functions) left out as JSON.stringify leaves it out. Strings and
 * numbers are written as JSON.stringify writes them.
 */
export function canonical(value: unknown): string {
  // A round trip first: toJSON runs, undefined goes, and what is left is plain data.
  return write(JSON.parse(JSON.stringify(value ?? null)) as unknown);
}

function write(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(write).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${write((value as Record<string, unknown>)[k])}`).join(',')}}`;
}

/** The SHA-256 of a value's canonical form, as 64 hex characters. */
export function digestOf(value: unknown): string {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}
