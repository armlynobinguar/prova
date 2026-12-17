import { SEPS, type Route, type Sep } from './sep.ts';
import type { Claims } from './token.ts';

/** One SEP call the page made and what came back. */
export interface SepCall {
  id: string;
  /** Milliseconds since epoch when the page sent it. */
  at: number;
  /** Milliseconds until the answer arrived. */
  ms: number;
  method: string;
  /** The full URL that answered. */
  url: string;
  /** The URL the page asked for, when Prova answered in another anchor's place. */
  routedFrom?: string;
  sep: Sep;
  route: Route;
  /** HTTP status, or 0 when no answer came (network or CORS). */
  status: number;
  /** Why no answer came. */
  error?: string;
  /** Whether it carried a bearer token, and the claims when that was a JWT. */
  bearer: boolean;
  claims: Claims | null;
  requestBody: unknown;
  responseBody: unknown;
}

/** Bodies longer than this are cut: the log lives in memory. */
export const MAX_BODY = 32 * 1024;

const isString = (v: unknown): v is string => typeof v === 'string';

/**
 * Checks a call that came through the page. Any script there can send one, so
 * nothing is kept unless it has exactly the shape the checks rely on.
 */
export function isSepCall(value: unknown): value is SepCall {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    isString(c.id) &&
    c.id.length <= 64 &&
    Number.isFinite(c.at) &&
    Number.isFinite(c.ms) &&
    isString(c.method) &&
    /^[A-Z]{1,10}$/.test(c.method) &&
    isString(c.url) &&
    c.url.length <= 4096 &&
    URL.canParse(c.url) &&
    (c.routedFrom === undefined || (isString(c.routedFrom) && URL.canParse(c.routedFrom))) &&
    (SEPS as readonly unknown[]).includes(c.sep) &&
    isString(c.route) &&
    Number.isInteger(c.status) &&
    (c.error === undefined || isString(c.error)) &&
    typeof c.bearer === 'boolean' &&
    (c.claims === null || typeof c.claims === 'object') &&
    JSON.stringify([c.requestBody, c.responseBody]).length <= 3 * MAX_BODY
  );
}
