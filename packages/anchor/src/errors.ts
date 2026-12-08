import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** SEP endpoints answer errors as `{ "error": "<message>" }`. */
export function sepError(c: Context, status: ContentfulStatusCode, message: string) {
  return c.json({ error: message }, status);
}
