import type { Draft } from './collection.ts';
import { jsonProblem, resolveJson, type JsonProblem } from './json.ts';
import { resolve } from './variables.ts';

/** A request with every value in it, ready to go. */
export interface Ready {
  method: string;
  url: string;
  headers: [string, string][];
  /** Null for none. */
  body: string | null;
}

export type Problem =
  | { kind: 'missing'; names: string[] }
  | { kind: 'url'; url: string }
  | { kind: 'elsewhere'; origin: string }
  | { kind: 'header'; name: string }
  | ({ kind: 'json' } & JsonProblem);

type ValueOf = (name: string) => string;

/** What is still missing stays readable, as {{name}}. */
const encode = (t: string) => encodeURIComponent(t).replace(/%7B%7B(\w+)%7D%7D/g, '{{$1}}');

/** The URL of a draft with its params, as far as its variables go. */
export function urlOf(d: Draft, valueOf: ValueOf): { text: string; missing: string[] } {
  const base = resolve(d.url.trim(), valueOf);
  const missing = [...base.missing];
  const query: string[] = [];
  for (const p of d.params) {
    if (p.name.trim() === '') continue;
    const name = resolve(p.name.trim(), valueOf);
    const value = resolve(p.value, valueOf);
    missing.push(...name.missing, ...value.missing);
    query.push(`${encode(name.text)}=${encode(value.text)}`);
  }
  const join = query.length === 0 ? '' : base.text.includes('?') ? '&' : '?';
  return { text: base.text + join + query.join('&'), missing: [...new Set(missing)] };
}

const BODYLESS = ['GET', 'HEAD'];
export const takesBody = (method: string) => !BODYLESS.includes(method);

function isHeader(name: string, value: string): boolean {
  try {
    new Headers([[name, value]]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Turns a draft into a request, or says what stands in the way. `origin` is the
 * only place requests may go: the anchor this page came with. On the site that
 * anchor runs in the tab, so a request anywhere else could only be answered by
 * the wrong one; elsewhere, a test token has no business with another server.
 */
export function build(
  d: Draft,
  valueOf: ValueOf,
  origin: string,
): { ok: true; request: Ready } | { ok: false; problem: Problem } {
  const no = (problem: Problem) => ({ ok: false as const, problem });
  const source = takesBody(d.method) ? d.body : '';
  const wrong = source.trim() === '' ? null : jsonProblem(source);
  if (wrong) return no({ kind: 'json', ...wrong });

  const url = urlOf(d, valueOf);
  const body = source.trim() === '' ? null : resolveJson(source, valueOf);
  const headers = d.headers
    .filter((h) => h.name.trim() !== '')
    .map((h) => ({ name: h.name.trim(), value: resolve(h.value.trim(), valueOf) }));
  const missing = [...url.missing, ...headers.flatMap((h) => h.value.missing), ...(body?.missing ?? [])];
  if (missing.length > 0) return no({ kind: 'missing', names: [...new Set(missing)] });

  if (!URL.canParse(url.text)) return no({ kind: 'url', url: url.text });
  const parsed = new URL(url.text);
  if (parsed.origin !== origin) return no({ kind: 'elsewhere', origin: parsed.origin });
  const bad = headers.find((h) => !isHeader(h.name, h.value.text));
  if (bad) return no({ kind: 'header', name: bad.name });
  return {
    ok: true,
    request: {
      method: d.method,
      url: parsed.href,
      headers: headers.map((h) => [h.name, h.value.text]),
      body: body?.text ?? null,
    },
  };
}
